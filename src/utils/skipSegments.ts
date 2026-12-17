/** A saved position below this is treated as starting from the beginning. */
export const MIN_RESUME_SEC = 3;

export const AUTO_SKIP_STORAGE_KEY = 'yotsuba_auto_skip_segments';

/** Cooldown after a seek or skip so stale timeupdate ticks cannot double-trigger. */
export const SKIP_SEEK_COOLDOWN_MS = 1500;

/** Maximum forward step (seconds) treated as natural playback rather than a seek. */
const MAX_PLAYBACK_STEP_SEC = 3;

export type SkipKind = 'intro' | 'outro';

export interface SkipRange {
  startSec: number;
  endSec: number;
}

export type SkipRanges = Partial<Record<SkipKind, SkipRange | null>>;

export interface SkipEpisodeState {
  episodeId: string | null;
  /** Segments suppressed because they were already auto-skipped or manually seeked into. */
  suppressed: Set<SkipKind>;
  /** Segments the viewer explicitly clicked Unskip on during this episode. */
  unskipped: Set<SkipKind>;
  lastTimeSec: number | null;
  cooldownUntilMs: number;
}

export interface EvaluateAutoSkipParams {
  enabled: boolean;
  isPlaying: boolean;
  inWatchParty: boolean;
  loading: boolean;
  waitingForResume: boolean;
  ranges: SkipRanges;
  currentTime: number;
  durationSec: number;
  nowMs: number;
}

const KINDS: SkipKind[] = ['intro', 'outro'];

export function loadAutoSkipSegments(
  fallback = false,
  storage?: Pick<Storage, 'getItem'> | null
): boolean {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return fallback;
  try {
    const raw = store.getItem(AUTO_SKIP_STORAGE_KEY);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return fallback;
  } catch {
    return fallback;
  }
}

export function saveAutoSkipSegments(
  enabled: boolean,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return;
  try {
    store.setItem(AUTO_SKIP_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

export function createSkipEpisodeState(episodeId: string | null): SkipEpisodeState {
  return {
    episodeId,
    suppressed: new Set<SkipKind>(),
    unskipped: new Set<SkipKind>(),
    lastTimeSec: null,
    cooldownUntilMs: 0,
  };
}

/** The opening or ending that `positionSec` is in, if any. */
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

/** Record an explicit Unskip so the segment plays through on this episode. */
export function markUnskipped(
  state: SkipEpisodeState,
  kind: SkipKind,
  startSec: number,
  nowMs: number
): void {
  state.unskipped.add(kind);
  state.suppressed.add(kind);
  state.cooldownUntilMs = nowMs + SKIP_SEEK_COOLDOWN_MS;
  state.lastTimeSec = startSec;
}

/**
 * Decide whether to auto-skip right now based on natural forward playback entry.
 * Mutates `state` to track playback position, suppressed segments, and post-skip cooldown.
 */
export function evaluateAutoSkip(
  state: SkipEpisodeState,
  params: EvaluateAutoSkipParams
): SkipKind | null {
  const {
    enabled,
    isPlaying,
    inWatchParty,
    loading,
    waitingForResume,
    ranges,
    currentTime,
    durationSec,
    nowMs,
  } = params;

  if (loading || waitingForResume) {
    return null;
  }

  const prevTime = state.lastTimeSec;
  state.lastTimeSec = currentTime;

  if (!enabled || !isPlaying || inWatchParty) {
    return null;
  }

  if (nowMs < state.cooldownUntilMs) {
    return null;
  }

  const kind = segmentAt(ranges, currentTime);
  if (!kind || state.unskipped.has(kind) || state.suppressed.has(kind)) {
    return null;
  }

  const range = ranges[kind];
  if (!range) return null;

  const crossedNaturally =
    prevTime !== null &&
    currentTime >= prevTime &&
    currentTime - prevTime <= MAX_PLAYBACK_STEP_SEC &&
    segmentAt(ranges, prevTime) !== kind;

  const startedAtZeroOpening =
    kind === 'intro' &&
    range.startSec <= 2 &&
    currentTime <= range.startSec + 2 &&
    (prevTime === null || prevTime <= 1);

  if (!crossedNaturally && !startedAtZeroOpening) {
    // Playback jumped directly into this segment (e.g. resume or scrub); do not fight it.
    state.suppressed.add(kind);
    return null;
  }

  state.suppressed.add(kind);
  state.cooldownUntilMs = nowMs + SKIP_SEEK_COOLDOWN_MS;
  state.lastTimeSec = skipTargetSec(range, durationSec);
  return kind;
}
