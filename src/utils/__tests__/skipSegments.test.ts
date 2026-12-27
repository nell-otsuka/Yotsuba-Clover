import { describe, expect, it } from 'vitest';
import {
  createSkipEpisodeState,
  evaluateAutoSkip,
  markManualSeek,
  markUnskipped,
  segmentAt,
  SKIP_SEEK_COOLDOWN_MS,
  skipTargetSec,
} from '../skipSegments';

const madoka = { intro: { startSec: 178, endSec: 268 }, outro: { startSec: 1436, endSec: 1526 } };
const zeroOp = { intro: { startSec: 0, endSec: 87 }, outro: { startSec: 1320, endSec: 1410 } };

function makeParams(
  overrides: Partial<Parameters<typeof evaluateAutoSkip>[1]> = {}
): Parameters<typeof evaluateAutoSkip>[1] {
  return {
    enabled: true,
    isPlaying: true,
    inWatchParty: false,
    loading: false,
    waitingForResume: false,
    ranges: madoka,
    currentTime: 0,
    durationSec: 1530,
    nowMs: 10_000,
    ...overrides,
  };
}

describe('skipSegments', () => {
  it('auto-skips only on natural forward entry into an opening or ending', () => {
    const state = createSkipEpisodeState('ep-1');
    expect(evaluateAutoSkip(state, makeParams({ currentTime: 177.5, nowMs: 1000 }))).toBeNull();
    expect(evaluateAutoSkip(state, makeParams({ currentTime: 178.2, nowMs: 1500 }))).toBe('intro');
    // Stale timeupdate ticks right after the skip do not double-trigger
    expect(evaluateAutoSkip(state, makeParams({ currentTime: 178.4, nowMs: 1700 }))).toBeNull();
    // Crossing into the ending later still auto-skips once
    expect(
      evaluateAutoSkip(
        state,
        makeParams({ currentTime: 1435.5, nowMs: 10_000 + SKIP_SEEK_COOLDOWN_MS })
      )
    ).toBeNull();
    expect(
      evaluateAutoSkip(
        state,
        makeParams({ currentTime: 1436.2, nowMs: 10_500 + SKIP_SEEK_COOLDOWN_MS })
      )
    ).toBe('outro');
  });

  it('auto-skips an opening that begins at 0:00 once playback starts', () => {
    const state = createSkipEpisodeState('ep-2');
    expect(
      evaluateAutoSkip(state, makeParams({ ranges: zeroOp, currentTime: 0, isPlaying: false }))
    ).toBeNull();
    expect(
      evaluateAutoSkip(state, makeParams({ ranges: zeroOp, currentTime: 0.4, isPlaying: true }))
    ).toBe('intro');
    // Never fires a second time on the same episode
    expect(
      evaluateAutoSkip(
        state,
        makeParams({
          ranges: zeroOp,
          currentTime: 0.8,
          isPlaying: true,
          nowMs: 10_000 + SKIP_SEEK_COOLDOWN_MS + 100,
        })
      )
    ).toBeNull();
  });

  it('never auto-skips while paused, loading, waiting for resume, disabled, or in a Syncplay watch party', () => {
    const checkBlocked = (overrides: Partial<Parameters<typeof evaluateAutoSkip>[1]>) => {
      const state = createSkipEpisodeState('ep-3');
      evaluateAutoSkip(state, makeParams({ currentTime: 177.5, nowMs: 1000 }));
      expect(
        evaluateAutoSkip(state, makeParams({ currentTime: 178.2, nowMs: 1500, ...overrides }))
      ).toBeNull();
    };
    checkBlocked({ enabled: false });
    checkBlocked({ isPlaying: false });
    checkBlocked({ inWatchParty: true });
    checkBlocked({ loading: true });
    checkBlocked({ waitingForResume: true });
  });

  it('does not fight manual seeks into a segment or unskipped segments', () => {
    const state = createSkipEpisodeState('ep-4');
    markManualSeek(state, madoka, 200);
    expect(
      evaluateAutoSkip(
        state,
        makeParams({ currentTime: 201, nowMs: 1000 + SKIP_SEEK_COOLDOWN_MS + 500 })
      )
    ).toBeNull();

    const state2 = createSkipEpisodeState('ep-5');
    markUnskipped(state2, 'intro', 178, 1000);
    // Unskipped playthrough does not immediately re-skip
    expect(
      evaluateAutoSkip(
        state2,
        makeParams({ currentTime: 179, nowMs: 1000 + SKIP_SEEK_COOLDOWN_MS + 500 })
      )
    ).toBeNull();
    // Seeking back before the segment re-arms auto-skip for the next natural entry
    markManualSeek(state2, madoka, 175);
    expect(evaluateAutoSkip(state2, makeParams({ currentTime: 177.5, nowMs: 5000 }))).toBeNull();
    expect(evaluateAutoSkip(state2, makeParams({ currentTime: 178.2, nowMs: 5500 }))).toBe('intro');
  });

  it('re-arms auto-skip when seeking back before a segment after toggling auto-skip on', () => {
    const state = createSkipEpisodeState('ep-6');
    // User had auto-skip off and seeked directly into the opening
    markManualSeek(state, madoka, 200);
    expect(
      evaluateAutoSkip(state, makeParams({ enabled: false, currentTime: 201, nowMs: 1000 }))
    ).toBeNull();
    // User turns auto-skip on, seeks just before the opening, and plays into it
    markManualSeek(state, madoka, 177);
    expect(
      evaluateAutoSkip(state, makeParams({ enabled: true, currentTime: 177.5, nowMs: 1500 }))
    ).toBeNull();
    expect(
      evaluateAutoSkip(state, makeParams({ enabled: true, currentTime: 178.2, nowMs: 2200 }))
    ).toBe('intro');
  });

  it('lands cleanly outside segmentAt after a skip', () => {
    const landing = skipTargetSec(madoka.intro, 1530);
    expect(landing).toBe(268);
    expect(segmentAt(madoka, landing)).toBeNull();
    expect(segmentAt(madoka, 267.6)).toBeNull();
  });

  it('scales natural forward step tolerance by playbackRate', () => {
    const normal = createSkipEpisodeState('ep-rate-1');
    expect(
      evaluateAutoSkip(normal, makeParams({ currentTime: 175, playbackRate: 1, nowMs: 1000 }))
    ).toBeNull();
    // A 4s jump at 1x exceeds MAX_PLAYBACK_STEP_SEC (3s) so it is treated as a seek
    expect(
      evaluateAutoSkip(normal, makeParams({ currentTime: 179, playbackRate: 1, nowMs: 2000 }))
    ).toBeNull();

    const fast = createSkipEpisodeState('ep-rate-2');
    expect(
      evaluateAutoSkip(fast, makeParams({ currentTime: 175, playbackRate: 2, nowMs: 1000 }))
    ).toBeNull();
    // A 4s jump at 2x is within scaled tolerance (6s) so auto-skip fires
    expect(
      evaluateAutoSkip(fast, makeParams({ currentTime: 179, playbackRate: 2, nowMs: 2000 }))
    ).toBe('intro');
  });

  it('sets post-skip cooldown and ignores ticks until cooldown expires', () => {
    const state = createSkipEpisodeState('ep-cd');
    expect(evaluateAutoSkip(state, makeParams({ currentTime: 177.5, nowMs: 1000 }))).toBeNull();
    expect(evaluateAutoSkip(state, makeParams({ currentTime: 178.2, nowMs: 1500 }))).toBe('intro');
    expect(state.cooldownUntilMs).toBe(1500 + SKIP_SEEK_COOLDOWN_MS);
    expect(
      evaluateAutoSkip(state, makeParams({ currentTime: 1436.2, nowMs: 1500 + SKIP_SEEK_COOLDOWN_MS - 1 }))
    ).toBeNull();
  });

  it('auto-skips recap segments independently via skipRecaps, including recaps starting at 0:00', () => {
    const withRecap = {
      recap: { startSec: 0, endSec: 60 },
      intro: { startSec: 120, endSec: 210 },
      outro: { startSec: 1400, endSec: 1490 },
    };

    expect(segmentAt(withRecap, 10)).toBe('recap');
    expect(skipTargetSec(withRecap.recap, 1500)).toBe(60);

    // skipRecaps=true, autoSkipSegments=false skips recap only
    const recapOnly = createSkipEpisodeState('ep-recap-only');
    expect(
      evaluateAutoSkip(
        recapOnly,
        makeParams({ enabled: false, skipRecaps: true, ranges: withRecap, currentTime: 0.4 })
      )
    ).toBe('recap');
    expect(
      evaluateAutoSkip(
        recapOnly,
        makeParams({
          enabled: false,
          skipRecaps: true,
          ranges: withRecap,
          currentTime: 119.5,
          nowMs: 15_000,
        })
      )
    ).toBeNull();
    expect(
      evaluateAutoSkip(
        recapOnly,
        makeParams({
          enabled: false,
          skipRecaps: true,
          ranges: withRecap,
          currentTime: 120.2,
          nowMs: 15_500,
        })
      )
    ).toBeNull();

    // autoSkipSegments=true, skipRecaps=false leaves recap alone and skips intro
    const introOnly = createSkipEpisodeState('ep-intro-only');
    expect(
      evaluateAutoSkip(
        introOnly,
        makeParams({ enabled: true, skipRecaps: false, ranges: withRecap, currentTime: 0.4 })
      )
    ).toBeNull();
    expect(
      evaluateAutoSkip(
        introOnly,
        makeParams({
          enabled: true,
          skipRecaps: false,
          ranges: withRecap,
          currentTime: 119.5,
          nowMs: 15_000,
        })
      )
    ).toBeNull();
    expect(
      evaluateAutoSkip(
        introOnly,
        makeParams({
          enabled: true,
          skipRecaps: false,
          ranges: withRecap,
          currentTime: 120.2,
          nowMs: 15_500,
        })
      )
    ).toBe('intro');
  });
});
