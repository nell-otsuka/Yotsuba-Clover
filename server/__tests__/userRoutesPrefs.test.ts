import http from 'node:http';
import { AddressInfo } from 'node:net';
import express, { RequestHandler } from 'express';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { createUserRoutes, pickSafePrefs } from '../routes/userRoutes.js';
import type { JellyfinClient } from '../services/jellyfinClient.js';
import type { SessionStore } from '../store/sessionStore.js';
import type { UserProfileStore } from '../store/userProfileStore.js';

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

describe('createUserRoutes body validation', () => {
  it('returns 400 for non-string username and ignores non-string displayName without throwing 500', async () => {
    const createUser = vi.fn(async (_tok: string, name: string) => ({
      Id: 'u-new',
      Name: name,
      Policy: { IsAdministrator: false },
    }));
    const updatePrefs = vi.fn();
    const hydrate = vi.fn((u: { Id: string; Name: string }) => ({ id: u.Id, name: u.Name }));
    const passAdmin: RequestHandler = (req, _res, next) => {
      (req as AuthenticatedRequest).session = {
        sessionId: 's1',
        userId: 'admin',
        username: 'admin',
        isAdmin: true,
        jellyfinToken: 'tok',
      } as AuthenticatedRequest['session'];
      next();
    };
    const app = express();
    app.use(express.json());
    app.use(
      '/api/users',
      createUserRoutes({
        jellyfin: { createUser } as unknown as JellyfinClient,
        sessions: {} as SessionStore,
        profiles: { updatePrefs, hydrate } as unknown as UserProfileStore,
        requireAuth: passAdmin,
        requireAdmin: passAdmin,
        requireAdminOrMod: passAdmin,
      })
    );
    const server: http.Server = app.listen(0);
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      for (const badUsername of [123, ['alice'], { name: 'alice' }, true]) {
        const res = await fetch(`${base}/api/users`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: badUsername, password: 'secret' }),
        });
        expect(res.status).toBe(400);
      }

      const okRes = await fetch(`${base}/api/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'alice', password: 'secret', displayName: 456 }),
      });
      expect(okRes.status).toBe(201);
      expect(createUser).toHaveBeenCalledWith('tok', 'alice', 'secret');
      expect(updatePrefs).not.toHaveBeenCalled();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
