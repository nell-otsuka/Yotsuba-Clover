export interface Cue {
  start: number;
  end: number;
  text: string;
}

const CUE_RE =
  /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})\s*-->\s*(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})[^\n]*\n([\s\S]*?)(?=\n[ \t]*\n|$)/g;

function seconds(h: string | undefined, m: string, s: string, ms: string): number {
  return Number(h || 0) * 3600 + Number(m) * 60 + Number(s) + Number(ms.padEnd(3, '0')) / 1000;
}

/** Reads the cues of a WebVTT or SRT text. */
export function parseCues(raw: string): Cue[] {
  const cues: Cue[] = [];
  for (const m of raw.replace(/\r\n?/g, '\n').matchAll(CUE_RE)) {
    cues.push({
      start: seconds(m[1], m[2], m[3], m[4]),
      end: seconds(m[5], m[6], m[7], m[8]),
      text: m[9].trim(),
    });
  }
  return cues;
}

/** What is spoken in a cue, without tags, sound descriptions, music and links. */
export function spokenText(text: string): string {
  return text
    .replace(/<[^>]*>|\{[^}]*\}/g, '')
    .replace(/\[[^\]]*\]|\([^)]*\)/g, '')
    .replace(/[♪♫#].*/g, '')
    .replace(/\S*(?:www\.|https?:)\S*/gi, '')
    .trim();
}

/** Cues in which someone speaks. */
export function spokenCues(cues: Cue[]): Cue[] {
  return cues.filter((c) => /[\p{L}\p{N}]{2}/u.test(spokenText(c.text)));
}

/** Fewer lines than this per minute means only some scenes are covered, such as foreign dialogue. */
const PARTIAL_CUES_PER_MIN = 1;

export function isPartial(spoken: Cue[], durationSec: number): boolean {
  return spoken.length < (durationSec / 60) * PARTIAL_CUES_PER_MIN;
}

function stamp(sec: number): string {
  const ms = Math.round(sec * 1000);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(Math.floor(ms / 3_600_000))}:${two(Math.floor(ms / 60_000) % 60)}:${two(
    Math.floor(ms / 1000) % 60
  )}.${String(ms % 1000).padStart(3, '0')}`;
}

/**
 * Adds the translated foreign lines of a partial subtitle to a full one, where the full one shows
 * nothing or only says which language is spoken.
 */
export function addForeignLines(fullVtt: string, partialVtt: string): string {
  const spoken = spokenCues(parseCues(fullVtt));
  const missing = spokenCues(parseCues(partialVtt)).filter(
    (line) =>
      !/\bYTS\b|\bYIFY\b|subtitles? by/i.test(line.text) &&
      !spoken.some(
        (c) =>
          Math.min(c.end, line.end) - Math.max(c.start, line.start) > (line.end - line.start) / 2
      )
  );
  if (missing.length === 0) return fullVtt;
  const extra = missing.map((c) => `${stamp(c.start)} --> ${stamp(c.end)}\n${c.text}`);
  return `${fullVtt.trimEnd()}\n\n${extra.join('\n\n')}\n`;
}
