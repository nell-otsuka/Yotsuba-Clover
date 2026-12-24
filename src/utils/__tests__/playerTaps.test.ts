import { describe, expect, it } from 'vitest';
import { readTap, TapState, TapZone, tapZone } from '../playerTaps';

function tapAll(taps: [TapZone, number][]) {
  let state: TapState | null = null;
  return taps.map(([zone, at]) => {
    const result = readTap(state, zone, at);
    state = result.state;
    return result.action;
  });
}

describe('player taps', () => {
  it('splits the picture in two sides and a middle', () => {
    expect([10, 200, 390].map((x) => tapZone(x, 400))).toEqual(['left', 'middle', 'right']);
  });

  it('answers a tap in the middle at once', () => {
    expect(
      tapAll([
        ['middle', 0],
        ['middle', 100],
      ])
    ).toEqual(['toggle', 'toggle']);
  });

  it('skips on a double tap and again on every tap after it', () => {
    expect(
      tapAll([
        ['right', 0],
        ['right', 200],
        ['right', 800],
        ['right', 1400],
      ])
    ).toEqual(['wait', 'skip', 'skip', 'skip']);
  });

  it('does not skip for slow taps or taps on different sides', () => {
    expect(
      tapAll([
        ['left', 0],
        ['left', 400],
      ])
    ).toEqual(['wait', 'wait']);
    expect(
      tapAll([
        ['left', 0],
        ['right', 100],
      ])
    ).toEqual(['wait', 'wait']);
  });
});
