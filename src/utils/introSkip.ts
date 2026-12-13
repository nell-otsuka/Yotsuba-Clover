/** A saved position below this is treated as starting from the beginning. */
export const MIN_RESUME_SEC = 3;

interface IntroSkipState {
  enabled: boolean;
  alreadySkipped: boolean;
  /** Where this episode was saved, before playback started. */
  resumeSec: number;
  positionSec: number;
  intro: { startSec: number; endSec: number } | null | undefined;
}

/**
 * Skips the opening only for an episode that starts from the beginning. A saved position
 * always wins, even while the player still shows 0:00 before it has jumped there.
 */
export function shouldAutoSkipIntro({
  enabled,
  alreadySkipped,
  resumeSec,
  positionSec,
  intro,
}: IntroSkipState): boolean {
  if (!enabled || alreadySkipped || !intro || resumeSec > MIN_RESUME_SEC) return false;
  return positionSec >= intro.startSec && positionSec <= intro.endSec;
}
