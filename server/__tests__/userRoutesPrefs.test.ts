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

  it('keeps only the name, server and lock of saved rooms, never a password', () => {
    const room = { name: ' Movie Night ', server: 'sync.example.com:8999' };
    expect(
      pickSafePrefs({
        savedSyncplayRooms: [{ ...room, needsPassword: true, password: 'made-up' }, room],
      })
    ).toEqual({
      savedSyncplayRooms: [
        { name: 'Movie Night', server: 'sync.example.com:8999', needsPassword: true },
        { name: 'Movie Night', server: 'sync.example.com:8999' },
      ],
    });
    expect(pickSafePrefs({ savedSyncplayRooms: [] })).toEqual({ savedSyncplayRooms: [] });
    expect(pickSafePrefs({ savedSyncplayRooms: [{ name: '', server: 'a' }] })).toEqual({});
    expect(pickSafePrefs({ savedSyncplayRooms: Array(21).fill(room) })).toEqual({});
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

  it('validates skipRecaps as a strict boolean', () => {
    expect(pickSafePrefs({ skipRecaps: true })).toEqual({ skipRecaps: true });
    expect(pickSafePrefs({ skipRecaps: false })).toEqual({ skipRecaps: false });
    expect(pickSafePrefs({ skipRecaps: 'true' })).toEqual({});
  });
});
