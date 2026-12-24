export type TapZone = 'left' | 'middle' | 'right';

export interface TapState {
  zone: TapZone;
  at: number;
  /** Already skipping, so every further tap on this side skips again. */
  skipping: boolean;
}

/** Two taps on one side within this time skip. */
export const DOUBLE_TAP_MS = 260;
/** Once skipping, further taps may come a little slower. */
export const SKIP_CHAIN_MS = 700;

/** `wait` shows or hides the controls once no second tap can follow. */
export type TapAction = 'toggle' | 'wait' | 'skip';

export function tapZone(x: number, width: number): TapZone {
  if (x < width * 0.35) return 'left';
  return x > width * 0.65 ? 'right' : 'middle';
}

export function readTap(
  prev: TapState | null,
  zone: TapZone,
  now: number
): { action: TapAction; state: TapState } {
  const follows =
    zone !== 'middle' &&
    prev?.zone === zone &&
    now - prev.at <= (prev.skipping ? SKIP_CHAIN_MS : DOUBLE_TAP_MS);
  return {
    action: follows ? 'skip' : zone === 'middle' ? 'toggle' : 'wait',
    state: { zone, at: now, skipping: follows },
  };
}
