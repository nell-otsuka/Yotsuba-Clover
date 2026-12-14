import { describe, expect, it } from 'vitest';
import { MpvExpected, readMpv } from '../mpvSync';

const playing: MpvExpected = {
  position: 100,
  paused: false,
  at: 0,
  settleUntil: 0,
};
const state = (position: number, paused = false, extra = {}) => ({
  position,
  paused,
  loading: false,
  ended: false,
  ...extra,
});

describe('readMpv', () => {
  it('sees nothing in normal playback', () => {
    const read = readMpv(playing, state(100.3), 250);
    expect(read.paused).toBeUndefined();
    expect(read.soughtTo).toBeUndefined();
    expect(read.expected.position).toBe(100.3);
  });

  it('sees the viewer pause and jump', () => {
    expect(readMpv(playing, state(100.2, true), 250).paused).toBe(true);
    expect(readMpv(playing, state(400), 250).soughtTo).toBe(400);
  });

  it('waits for our own command to take effect', () => {
    const commanded = { position: 600, paused: true, at: 0, settleUntil: 600 };
    const read = readMpv(commanded, state(100), 250);
    expect(read.soughtTo).toBeUndefined();
    expect(read.expected).toEqual(commanded);
  });

  it('does not take buffering for a jump back', () => {
    const stuck = readMpv(playing, state(100, false, { loading: true }), 5000);
    expect(readMpv(stuck.expected, state(100.2), 5250).soughtTo).toBeUndefined();
  });

  it('does not take the end of the video for a pause', () => {
    expect(readMpv(playing, state(100.2, true, { ended: true }), 250).paused).toBeUndefined();
  });
});
