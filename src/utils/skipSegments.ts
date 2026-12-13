/** A saved position below this is treated as starting from the beginning. */
export const MIN_RESUME_SEC = 3;

export type SkipKind = 'intro' | 'outro';

export interface SkipRange {
  startSec: number;
  endSec: number;
}

export type SkipRanges = Partial<Record<SkipKind, SkipRange | null>>;

const KINDS: SkipKind[] = ['intro', 'outro'];

/** The opening or ending that `positionSec` is in, if any. */
export function segmentAt(ranges: SkipRanges, positionSec: number): SkipKind | null {
  for (const kind of KINDS) {
    const range = ranges[kind];
    // The last second is left out, so a skip that lands on the end never counts as inside
    if (range && positionSec >= range.startSec && positionSec < range.endSec - 1) return kind;
  }
  return null;
}

/**
 * What to skip right now. Each opening and ending is skipped once per episode, wherever playback
 * runs into it, also after resuming. One the viewer seeked into by hand is left to play.
 */
export function segmentToSkip(
  enabled: boolean,
  ranges: SkipRanges,
  positionSec: number,
  handled: ReadonlySet<SkipKind>,
): SkipKind | null {
  if (!enabled) return null;
  const kind = segmentAt(ranges, positionSec);
  return kind && !handled.has(kind) ? kind : null;
}
