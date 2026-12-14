import { MpvState } from './tauriDesktop';

/** A jump bigger than this between two looks at MPV was the viewer's doing. */
const SEEK_SEC = 2;
/** How long MPV may take to show what we asked of it. */
export const SETTLE_MS = 600;

/** What MPV should look like if the viewer has not touched it. */
export interface MpvExpected {
  position: number;
  paused: boolean;
  /** When `position` was true, in milliseconds. */
  at: number;
  /** Until then MPV may still be catching up with our own command. */
  settleUntil: number;
}

/** What the viewer did in MPV since the last look, and what to expect from now on. */
export function readMpv(
  expected: MpvExpected,
  state: MpvState,
  now: number
): { expected: MpvExpected; paused?: boolean; soughtTo?: number } {
  // Nothing moves while loading, and a jump only shows once it is done
  if (state.loading) return { expected: { ...expected, at: now } };
  if (now < expected.settleUntil) return { expected };
  const next = {
    ...expected,
    position: state.position,
    paused: state.paused,
    at: now,
  };
  const moved = expected.paused ? 0 : (now - expected.at) / 1000;
  return {
    expected: next,
    // Reaching the end pauses MPV by itself
    paused: state.paused !== expected.paused && !state.ended ? state.paused : undefined,
    soughtTo:
      Math.abs(state.position - (expected.position + moved)) > SEEK_SEC
        ? state.position
        : undefined,
  };
}
