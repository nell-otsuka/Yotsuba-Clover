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

const TICKS_PER_SEC = 10_000_000;

const EXPLICIT_OP_RE = /^(op|opening)(\s*\d*|\b)/i;
const FALLBACK_INTRO_RE = /^(intro|theme|title\s*sequence)$/i;
const OUTRO_RE = /^(ed|ending|outro|credits|end\s*credits|ending\s*theme)(\s*\d*|\b)/i;

export function extractSegmentsFromMediaSegments(items: JellyfinMediaSegmentDto[] | undefined): {
  intro: TimeSegment | null;
  outro: TimeSegment | null;
} {
  let intro: TimeSegment | null = null;
  let outro: TimeSegment | null = null;

  for (const seg of items || []) {
    if (seg.StartTicks === undefined || !seg.EndTicks || seg.EndTicks <= seg.StartTicks) continue;
    const range: TimeSegment = {
      startSec: Math.round(seg.StartTicks / TICKS_PER_SEC),
      endSec: Math.round(seg.EndTicks / TICKS_PER_SEC),
    };
    const type = (seg.Type || '').toLowerCase();
    if (!intro && type === 'intro') {
      intro = range;
    } else if (!outro && type === 'outro') {
      outro = range;
    }
  }

  return { intro, outro };
}

export function extractSegmentsFromChapters(
  chapters: JellyfinChapterDto[] | undefined,
  durationSec: number
): { intro: TimeSegment | null; outro: TimeSegment | null } {
  if (!chapters || chapters.length === 0 || durationSec <= 0) {
    return { intro: null, outro: null };
  }

  const normalized = chapters
    .map((ch) => ({
      name: (ch.Name || '').trim(),
      startSec: Math.round((ch.StartPositionTicks || 0) / TICKS_PER_SEC),
    }))
    .sort((a, b) => a.startSec - b.startSec);

  const intervals = normalized.map((ch, idx) => {
    const nextStart = normalized[idx + 1]?.startSec ?? durationSec;
    return {
      name: ch.name,
      startSec: ch.startSec,
      endSec: Math.min(durationSec, Math.max(ch.startSec, nextStart)),
    };
  });

  // Prefer explicit OP / Opening over generic "Intro" (which is often a cold open in anime)
  const explicitOp = intervals.find((iv) => {
    const len = iv.endSec - iv.startSec;
    return EXPLICIT_OP_RE.test(iv.name) && len >= 30 && len <= 200;
  });

  const fallbackIntro = !explicitOp
    ? intervals.find((iv) => {
        const len = iv.endSec - iv.startSec;
        return FALLBACK_INTRO_RE.test(iv.name) && len >= 30 && len <= 180;
      })
    : undefined;

  const matchedIntro = explicitOp || fallbackIntro;

  const matchedOutro = intervals.find((iv) => {
    const len = iv.endSec - iv.startSec;
    return (
      OUTRO_RE.test(iv.name) &&
      len >= 20 &&
      len <= 240 &&
      iv.startSec >= durationSec * 0.5
    );
  });

  return {
    intro: matchedIntro ? { startSec: matchedIntro.startSec, endSec: matchedIntro.endSec } : null,
    outro: matchedOutro ? { startSec: matchedOutro.startSec, endSec: matchedOutro.endSec } : null,
  };
}
