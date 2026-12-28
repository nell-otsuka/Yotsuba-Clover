/** A saved position below this is treated as starting from the beginning. */
export const MIN_RESUME_SEC = 3;

/** Cooldown after a seek or skip so stale timeupdate ticks cannot double-trigger. */
export const SKIP_SEEK_COOLDOWN_MS = 1500;

/** Maximum forward step (seconds) treated as natural playback rather than a seek. */
const MAX_PLAYBACK_STEP_SEC = 3;

export type SkipKind = 'recap' | 'intro' | 'outro';

export interface SkipRange {
  startSec: number;
  endSec: number;
}

export type SkipRanges = Partial<Record<SkipKind, SkipRange | null>>;

export interface SkipEpisodeState {
  episodeId: string | null;
  /** Segments suppressed because they were already auto-skipped, unskipped, or manually seeked into. */
  suppressed: Set<SkipKind>;
  lastTimeSec: number | null;
  cooldownUntilMs: number;
}

export interface EvaluateAutoSkipParams {
  enabled: boolean;
  skipRecaps?: boolean;
  isPlaying: boolean;
  inWatchParty: boolean;
  loading: boolean;
  waitingForResume: boolean;
  ranges: SkipRanges;
  currentTime: number;
  durationSec: number;
  playbackRate?: number;
  nowMs: number;
}

const KINDS: SkipKind[] = ['recap', 'intro', 'outro'];

export function createSkipEpisodeState(episodeId: string | null): SkipEpisodeState {
  return {
    episodeId,
    suppressed: new Set<SkipKind>(),
    lastTimeSec: null,
    cooldownUntilMs: 0,
  };
}

/** The recap, opening, or ending that `positionSec` is in, if any. */
export function segmentAt(ranges: SkipRanges, positionSec: number): SkipKind | null {
  for (const kind of KINDS) {
    const range = ranges[kind];
    if (
      range &&
      range.endSec > range.startSec + 1 &&
      positionSec >= range.startSec &&
      positionSec < range.endSec - 0.5
    ) {
      return kind;
    }
  }
  return null;
}

/** Exact landing timestamp after skipping a segment, outside `segmentAt`. */
export function skipTargetSec(range: SkipRange, durationSec: number): number {
  const maxSec = durationSec > 0 ? Math.max(0, durationSec - 0.5) : range.endSec;
  return Math.min(maxSec, range.endSec);
}

/**
 * Record a manual or remote seek so auto-skip does not fight the viewer.
 * Seeking back before a segment re-arms it for natural forward playback entry.
 */
export function markManualSeek(
  state: SkipEpisodeState,
  ranges: SkipRanges,
  targetSec: number
): void {
  state.lastTimeSec = targetSec;
  const landed = segmentAt(ranges, targetSec);
  if (landed) {
    state.suppressed.add(landed);
  } else {
    state.cooldownUntilMs = 0;
  }
  for (const kind of KINDS) {
    const range = ranges[kind];
    if (range && targetSec < range.startSec) {
      state.suppressed.delete(kind);
    }
  }
}

/** Record an explicit Unskip so the current playthrough of the segment is not re-skipped. */
export function markUnskipped(
  state: SkipEpisodeState,
  kind: SkipKind,
  startSec: number,
  nowMs: number
): void {
  state.suppressed.add(kind);
  state.cooldownUntilMs = nowMs + SKIP_SEEK_COOLDOWN_MS;
  state.lastTimeSec = startSec;
}

function selectEligibleSegment(
  state: SkipEpisodeState,
  params: EvaluateAutoSkipParams
): { kind: SkipKind; range: SkipRange } | null {
  const { enabled, skipRecaps = false, isPlaying, inWatchParty, ranges, currentTime, nowMs } =
    params;
  if ((!enabled && !skipRecaps) || !isPlaying || inWatchParty) return null;
  if (nowMs < state.cooldownUntilMs) return null;
  const kind = segmentAt(ranges, currentTime);
  if (!kind || state.suppressed.has(kind)) return null;
  const kindEnabled = kind === 'recap' ? skipRecaps : enabled;
  const range = ranges[kind];
  return kindEnabled && range ? { kind, range } : null;
}

function isNaturalSkipEntry(entry: {
  prevTime: number | null;
  currentTime: number;
  kind: SkipKind;
  range: SkipRange;
  ranges: SkipRanges;
  playbackRate: number;
}): boolean {
  const { prevTime, currentTime, kind, range, ranges, playbackRate } = entry;
  const maxStepSec = MAX_PLAYBACK_STEP_SEC * Math.max(1, playbackRate);
  const crossedNaturally =
    prevTime !== null &&
    currentTime >= prevTime &&
    currentTime - prevTime <= maxStepSec &&
    segmentAt(ranges, prevTime) !== kind;
  if (crossedNaturally) return true;
  return (
    (kind === 'intro' || kind === 'recap') &&
    range.startSec <= 2 &&
    currentTime <= range.startSec + 2 &&
    (prevTime === null || prevTime <= 1)
  );
}

/**
 * Decide whether to auto-skip right now based on natural forward playback entry.
 * Mutates `state` to track playback position, suppressed segments, and post-skip cooldown.
 */
export function evaluateAutoSkip(
  state: SkipEpisodeState,
  params: EvaluateAutoSkipParams
): SkipKind | null {
  if (params.loading || params.waitingForResume) return null;

  const prevTime = state.lastTimeSec;
  state.lastTimeSec = params.currentTime;

  const eligible = selectEligibleSegment(state, params);
  if (!eligible) return null;

  const { kind, range } = eligible;
  const natural = isNaturalSkipEntry({
    prevTime,
    currentTime: params.currentTime,
    kind,
    range,
    ranges: params.ranges,
    playbackRate: params.playbackRate ?? 1,
  });

  state.suppressed.add(kind);
  if (!natural) {
    // Playback jumped directly into this segment (e.g. resume or scrub); do not fight it.
    return null;
  }

  state.cooldownUntilMs = params.nowMs + SKIP_SEEK_COOLDOWN_MS;
  state.lastTimeSec = skipTargetSec(range, params.durationSec);
  return kind;
}
