import { describe, expect, it } from 'vitest';
import { pickSafePrefs } from '../routes/userRoutes.js';

describe('PREF_VALIDATORS / pickSafePrefs', () => {
  it('accepts valid chat, sound, and lastSyncplayRoom preferences', () => {
    const result = pickSafePrefs({
      chatPopupModes: { fullscreen: false, cinema: true, normal: true, maxMessages: 5.4 },
      chatSound: false,
      chatSoundVolume: 72.6,
      lastSyncplayRoom: '  Friday Watch  ',
    });

    expect(result).toEqual({
      chatPopupModes: { fullscreen: false, cinema: true, normal: true, maxMessages: 5 },
      chatSound: false,
      chatSoundVolume: 73,
      lastSyncplayRoom: 'Friday Watch',
    });
  });

  it('rejects invalid chatPopupModes shapes and out-of-range values', () => {
    expect(pickSafePrefs({ chatPopupModes: null })).toEqual({});
    expect(pickSafePrefs({ chatPopupModes: [] })).toEqual({});
    expect(pickSafePrefs({ chatPopupModes: { fullscreen: true } })).toEqual({});
    expect(
      pickSafePrefs({
        chatPopupModes: { fullscreen: true, cinema: true, normal: false, maxMessages: 0 },
      })
    ).toEqual({});
    expect(
      pickSafePrefs({
        chatPopupModes: { fullscreen: true, cinema: true, normal: false, maxMessages: 11 },
      })
    ).toEqual({});
    expect(
      pickSafePrefs({
        chatPopupModes: { fullscreen: 'yes', cinema: true, normal: false, maxMessages: 3 },
      })
    ).toEqual({});
  });

  it('clamps chatSoundVolume and rejects non-numeric or blank room names', () => {
    expect(pickSafePrefs({ chatSoundVolume: 150 })).toEqual({ chatSoundVolume: 100 });
    expect(pickSafePrefs({ chatSoundVolume: -20 })).toEqual({ chatSoundVolume: 0 });
    expect(pickSafePrefs({ chatSoundVolume: Number.NaN })).toEqual({});
    expect(pickSafePrefs({ chatSoundVolume: '50' })).toEqual({});
    expect(pickSafePrefs({ chatSound: 'true' })).toEqual({});
    expect(pickSafePrefs({ lastSyncplayRoom: '   ' })).toEqual({});
    expect(pickSafePrefs({ lastSyncplayRoom: 'x'.repeat(129) })).toEqual({});
    expect(pickSafePrefs({ lastSyncplayRoom: 123 })).toEqual({});
  });
});
