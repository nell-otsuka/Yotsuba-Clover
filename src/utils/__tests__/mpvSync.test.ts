import { describe, expect, it } from 'vitest';
import { PlaybackInfo } from '../../api/playbackApi';
import {
  endedTooEarly,
  isLegacyMpvError,
  MpvExpected,
  mpvTracks,
  readMpv,
  resolveMpvStartSec,
} from '../mpvSync';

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

  it('tracks playback speed when checking for viewer seeks', () => {
    const fast: MpvExpected = { ...playing, speed: 2 };
    const read = readMpv(fast, state(104, false, { speed: 2 }), 2000);
    expect(read.soughtTo).toBeUndefined();
    expect(read.expected.speed).toBe(2);

    const slowed = readMpv(fast, state(102, false, { speed: 1 }), 2000);
    expect(slowed.soughtTo).toBeUndefined();
    expect(slowed.expected.speed).toBe(1);
  });

  it('falls back to expected speed when state omits speed', () => {
    const fast: MpvExpected = { ...playing, speed: 1.5 };
    const read = readMpv(fast, state(103), 2000);
    expect(read.soughtTo).toBeUndefined();
    expect(read.expected.speed).toBe(1.5);
  });
});

describe('resolveMpvStartSec', () => {
  it('uses the Jellyfin resume timestamp before local playback moves', () => {
    expect(resolveMpvStartSec(false, 0, 3960)).toBe(3960);
  });

  it('uses the live player position once the viewer has moved locally', () => {
    expect(resolveMpvStartSec(true, 120, 3960)).toBe(120);
  });

  it('clamps negative positions to zero', () => {
    expect(resolveMpvStartSec(true, -5, 0)).toBe(0);
  });
});

describe('isLegacyMpvError', () => {
  it('recognizes missing command errors from older desktop binaries', () => {
    expect(isLegacyMpvError('Command mpv_open not found')).toBe(true);
    expect(isLegacyMpvError('Command "mpv_open" not found')).toBe(true);
    expect(isLegacyMpvError('unknown command: mpv_open')).toBe(true);
  });

  it('does not swallow runtime MPV launch failures as legacy errors', () => {
    expect(isLegacyMpvError('Could not connect to MPV')).toBe(false);
    expect(isLegacyMpvError('MPV is not set up')).toBe(false);
    expect(isLegacyMpvError('sh: mpv: command not found')).toBe(false);
    expect(isLegacyMpvError('unknown command: seek')).toBe(false);
  });
});

describe('tracks for MPV', () => {
  const sub = (index: number, extra: object) => ({
    index,
    language: 'eng',
    codec: 'subrip',
    label: 'English',
    isDefault: false,
    vttUrl: '',
    ...extra,
  });
  const info = {
    audioTracks: [{ index: 1, language: 'jpn', label: 'Japanese', isDefault: true, trackInFile: 1 }],
    subtitlesInFile: 2,
    subtitleTracks: [
      sub(5, { isExternal: true, label: 'English SDH' }),
      sub(3, { trackInFile: 2, codec: 'ass', label: 'English (Full)' }),
      sub(2, { trackInFile: 1, foreignIndex: 6 }),
      sub(7, { isExternal: true, hidden: true }),
    ],
  } as unknown as PlaybackInfo;

  it('counts subtitles with their own file after the ones in the video', () => {
    expect(mpvTracks(info, 1, 3)).toMatchObject({ audioTrack: 1, subtitleTrack: 2 });
    expect(mpvTracks(info, 1, 5)).toEqual({
      audioTrack: 1,
      subtitleTrack: 3,
      subtitleFiles: ['/sub/5/English-SDH.vtt', '/sub/2/English.vtt?foreign=6'],
    });
    expect(mpvTracks(info, undefined, 2).subtitleTrack).toBe(4);
    expect(mpvTracks(info, undefined, null).subtitleTrack).toBeUndefined();
  });

  it('knows a lost connection from the real end', () => {
    expect(endedTooEarly(600, 1440)).toBe(true);
    expect(endedTooEarly(1436, 1440)).toBe(false);
    expect(endedTooEarly(10, 0)).toBe(false);
  });
});
