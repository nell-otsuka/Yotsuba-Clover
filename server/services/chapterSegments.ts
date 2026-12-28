import { TICKS_PER_SEC } from '../utils/ticks.js';

export interface TimeSegment {
  startSec: number;
  endSec: number;
}

export interface JellyfinChapterDto {
  StartPositionTicks?: number;
  Name?: string;
}

export interface JellyfinMediaSegmentDto {
  Type?: string;
  StartTicks?: number;
  EndTicks?: number;
}

export interface SkipSegments {
  recap: TimeSegment | null;
  intro: TimeSegment | null;
  outro: TimeSegment | null;
}

/** An anime opening or ending runs about a minute and a half. */
const TYPICAL_SONG_SEC = 90;

const RECAP_CHAPTER_RE =
  /^(?:recap|previously(?:\s+on.*)?|last\s+time(?:\s+on.*)?|summary|story\s+so\s+far)$/i;
const EXPLICIT_OP_RE =
  /^(?:op(?:\s*\d+)?|opening(?:\s*\d+|\s+(?:theme|song|sequence|credits))?)$/i;
const FALLBACK_INTRO_RE = /^(?:intro|theme|title\s*sequence)$/i;
const EXPLICIT_ED_RE =
  /^(?:ed(?:\s*\d+)?|ending(?:\s*\d+|\s+(?:theme|song|sequence|credits))?)$/i;
const FALLBACK_OUTRO_RE = /^(?:outro|credits|end\s*credits|closing\s*credits)$/i;

const length = (s: TimeSegment) => s.endSec - s.startSec;

function looksLikeRecap(s: TimeSegment, durationSec: number): boolean {
  const len = length(s);
  return len >= 10 && len <= 300 && (durationSec <= 0 || s.startSec < durationSec * 0.4);
}

function looksLikeOpening(s: TimeSegment, durationSec: number): boolean {
  const len = length(s);
  const maxLen = durationSec >= 3600 ? 300 : 180;
  return len >= 10 && len <= maxLen && (durationSec <= 0 || s.startSec < durationSec * 0.45);
}

function looksLikeEnding(s: TimeSegment, durationSec: number): boolean {
  const len = length(s);
  const maxLen = durationSec >= 3600 ? Math.max(600, Math.round(durationSec * 0.2)) : 240;
  return len >= 10 && len <= maxLen && (durationSec <= 0 || s.startSec >= durationSec * 0.4);
}

/** Of several candidates, the one closest to the length of a theme song. */
function closestToSong(candidates: TimeSegment[]): TimeSegment | null {
  let best: TimeSegment | null = null;
  for (const c of candidates) {
    if (
      !best ||
      Math.abs(length(c) - TYPICAL_SONG_SEC) < Math.abs(length(best) - TYPICAL_SONG_SEC)
    ) {
      best = c;
    }
  }
  return best;
}

/**
 * Openings and endings from Jellyfin's segments. Plugins can mark several openings for one
 * episode (a prologue chapter named "Intro" and the real OP), so the one that looks like a
 * theme song is chosen.
 */
export function extractSegmentsFromMediaSegments(
  items: JellyfinMediaSegmentDto[] | undefined,
  durationSec = 0,
): SkipSegments {
  const recaps: TimeSegment[] = [];
  const intros: TimeSegment[] = [];
  const outros: TimeSegment[] = [];
  for (const seg of items || []) {
    if (seg.StartTicks === undefined || !seg.EndTicks || seg.EndTicks <= seg.StartTicks) continue;
    const range: TimeSegment = {
      startSec: Math.round(seg.StartTicks / TICKS_PER_SEC),
      endSec: Math.round(seg.EndTicks / TICKS_PER_SEC),
    };
    const type = (seg.Type || '').toLowerCase();
    if (type === 'recap' && looksLikeRecap(range, durationSec)) recaps.push(range);
    if (type === 'intro' && looksLikeOpening(range, durationSec)) intros.push(range);
    if (type === 'outro' && looksLikeEnding(range, durationSec)) outros.push(range);
  }
  recaps.sort((a, b) => a.startSec - b.startSec);
  return {
    recap: recaps[0] ?? null,
    intro: closestToSong(intros),
    outro: closestToSong(outros),
  };
}

interface ChapterSegments extends SkipSegments {
  /** True when the chapter was named OP / Opening or ED / Ending, which is never a guess. */
  explicitIntro: boolean;
  explicitOutro: boolean;
}

export function extractSegmentsFromChapters(
  chapters: JellyfinChapterDto[] | undefined,
  durationSec: number,
): ChapterSegments {
  const none = {
    recap: null,
    intro: null,
    outro: null,
    explicitIntro: false,
    explicitOutro: false,
  };
  if (!chapters || chapters.length === 0 || durationSec <= 0) return none;

  const sorted = chapters
    .map((ch) => ({
      name: (ch.Name || '').trim(),
      startSec: Math.round((ch.StartPositionTicks || 0) / TICKS_PER_SEC),
    }))
    .sort((a, b) => a.startSec - b.startSec);
  const intervals = sorted.map((ch, idx) => ({
    name: ch.name,
    startSec: ch.startSec,
    endSec: Math.min(durationSec, Math.max(ch.startSec, sorted[idx + 1]?.startSec ?? durationSec)),
  }));
  const find = (re: RegExp, fits: (s: TimeSegment) => boolean) => {
    const found = intervals.find((iv) => re.test(iv.name) && fits(iv));
    return found ? { startSec: found.startSec, endSec: found.endSec } : null;
  };

  // A chapter called "Intro" is often a prologue in anime, so OP / Opening wins over it
  const recap = (s: TimeSegment) => looksLikeRecap(s, durationSec);
  const opening = (s: TimeSegment) => looksLikeOpening(s, durationSec);
  const ending = (s: TimeSegment) => looksLikeEnding(s, durationSec);
  const explicitIntro = find(EXPLICIT_OP_RE, opening);
  const explicitOutro = find(EXPLICIT_ED_RE, ending);
  return {
    recap: find(RECAP_CHAPTER_RE, recap),
    intro: explicitIntro ?? find(FALLBACK_INTRO_RE, opening),
    outro: explicitOutro ?? find(FALLBACK_OUTRO_RE, ending),
    explicitIntro: Boolean(explicitIntro),
    explicitOutro: Boolean(explicitOutro),
  };
}

/**
 * The recap, opening and ending to skip. Chapters named OP or ED are exact, so they come first.
 * Then Jellyfin's segments, then chapters with looser names such as "Intro" or "Credits".
 */
export function pickSkipSegments(
  chapters: JellyfinChapterDto[] | undefined,
  mediaSegments: JellyfinMediaSegmentDto[] | undefined,
  durationSec: number,
): SkipSegments {
  const fromChapters = extractSegmentsFromChapters(chapters, durationSec);
  const fromSegments = extractSegmentsFromMediaSegments(mediaSegments, durationSec);
  return {
    recap: fromSegments.recap ?? fromChapters.recap,
    intro: fromChapters.explicitIntro
      ? fromChapters.intro
      : (fromSegments.intro ?? fromChapters.intro),
    outro: fromChapters.explicitOutro
      ? fromChapters.outro
      : (fromSegments.outro ?? fromChapters.outro),
  };
}
