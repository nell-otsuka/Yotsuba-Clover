import { RequestHandler, Router } from 'express';
import { AuthenticatedRequest, SESSION_COOKIE } from '../middleware/auth.js';
import { JellyfinClient, JellyfinError } from '../services/jellyfinClient.js';
import type { ServiceKeyLoader } from '../services/serviceKeyLoader.js';
import type { SessionStore } from '../store/sessionStore.js';
import type { AniListHistoryStore } from '../store/anilistHistoryStore.js';
import type { RewatchStore } from '../store/rewatchStore.js';
import type { UserProfileStore } from '../store/userProfileStore.js';
import type { AccentId, SavedRoom, SubtitleSize, UserProfilePrefs, UserRole } from '../types.js';
import { normalizeUserId } from '../utils/userId.js';

interface UserRoutesDeps {
  jellyfin: JellyfinClient;
  sessions: SessionStore;
  profiles: UserProfileStore;
  anilistHistory?: AniListHistoryStore;
  rewatches?: RewatchStore;
  keyLoader?: ServiceKeyLoader;
  requireAuth: RequestHandler;
  requireAdmin: RequestHandler;
  requireAdminOrMod: RequestHandler;
}

const ACCENTS: readonly AccentId[] = [
  'white',
  'sakura',
  'ice',
  'emerald',
  'amber',
  'crimson',
  'violet',
];
const DEFAULT_PLAYERS = ['web', 'mpv'] as const;
const PREFERRED_SUBS = ['on', 'off'] as const;
const SUBTITLE_SIZES: readonly SubtitleSize[] = ['small', 'normal', 'large', 'xlarge'];
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
const MAX_DISPLAY_NAME_LEN = 64;
const MAX_SYNCPLAY_SERVER_LEN = 255;
const MAX_ROOM_NAME_LEN = 128;
const MAX_SAVED_ROOMS = 20;
const MIN_POPUP_LIMIT = 1;
const MAX_POPUP_LIMIT = 10;

type PrefValidator = (value: unknown) => unknown;

function validateSavedRooms(v: unknown): SavedRoom[] | undefined {
  if (!Array.isArray(v) || v.length > MAX_SAVED_ROOMS) return undefined;
  const rooms: SavedRoom[] = [];
  for (const raw of v) {
    const { name, server, needsPassword } = (raw || {}) as Record<string, unknown>;
    if (typeof name !== 'string' || typeof server !== 'string') return undefined;
    const room = { name: name.trim(), server: server.trim() };
    if (!room.name || room.name.length > MAX_ROOM_NAME_LEN) return undefined;
    if (!room.server || room.server.length > MAX_SYNCPLAY_SERVER_LEN) return undefined;
    rooms.push(needsPassword === true ? { ...room, needsPassword } : room);
  }
  return rooms;
}

function validateChatPopupModes(v: unknown) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const obj = v as Record<string, unknown>;
  if (
    typeof obj.fullscreen !== 'boolean' ||
    typeof obj.cinema !== 'boolean' ||
    typeof obj.normal !== 'boolean' ||
    typeof obj.maxMessages !== 'number' ||
    !Number.isFinite(obj.maxMessages)
  ) {
    return undefined;
  }
  const rounded = Math.round(obj.maxMessages);
  if (rounded < MIN_POPUP_LIMIT || rounded > MAX_POPUP_LIMIT) return undefined;
  return {
    fullscreen: obj.fullscreen,
    cinema: obj.cinema,
    normal: obj.normal,
    maxMessages: rounded,
  };
}

const PREF_VALIDATORS: Record<string, PrefValidator> = {
  displayName: (v) =>
    typeof v === 'string' && v.trim().length <= MAX_DISPLAY_NAME_LEN ? v.trim() : undefined,
  accent: (v) => (typeof v === 'string' && ACCENTS.includes(v as AccentId) ? v : undefined),
  detailBackdrop: (v) => (typeof v === 'boolean' ? v : undefined),
  defaultPlayer: (v) =>
    typeof v === 'string' && (DEFAULT_PLAYERS as readonly string[]).includes(v) ? v : undefined,
  preferredSubs: (v) =>
    typeof v === 'string' && (PREFERRED_SUBS as readonly string[]).includes(v) ? v : undefined,
  subtitleSize: (v) =>
    typeof v === 'string' && SUBTITLE_SIZES.includes(v as SubtitleSize) ? v : undefined,
  subtitleHonorifics: (v) => (typeof v === 'boolean' ? v : undefined),
  subtitleSoundDescriptions: (v) => (typeof v === 'boolean' ? v : undefined),
  autoPlay: (v) => (typeof v === 'boolean' ? v : undefined),
  autoSkipSegments: (v) => (typeof v === 'boolean' ? v : undefined),
  skipRecaps: (v) => (typeof v === 'boolean' ? v : undefined),
  autoNext: (v) => (typeof v === 'boolean' ? v : undefined),
  seekThumbnails: (v) => (typeof v === 'boolean' ? v : undefined),
  syncplayEnabled: (v) => (typeof v === 'boolean' ? v : undefined),
  syncplayServer: (v) =>
    typeof v === 'string' && v.trim().length <= MAX_SYNCPLAY_SERVER_LEN ? v.trim() : undefined,
  syncplayAutoReady: (v) => (typeof v === 'boolean' ? v : undefined),
  chatColor: (v) => (typeof v === 'string' && HEX_COLOR_RE.test(v) ? v.toLowerCase() : undefined),
  chatPopupModes: validateChatPopupModes,
  chatSound: (v) => (typeof v === 'boolean' ? v : undefined),
  chatSoundVolume: (v) =>
    typeof v === 'number' && Number.isFinite(v)
      ? Math.min(100, Math.max(0, Math.round(v)))
      : undefined,
  lastSyncplayRoom: (v) => {
    if (typeof v !== 'string') return undefined;
    const trimmed = v.trim();
    return trimmed.length > 0 && trimmed.length <= MAX_ROOM_NAME_LEN ? trimmed : undefined;
  },
  savedSyncplayRooms: validateSavedRooms,
  anilistAutoSync: (v) => (typeof v === 'boolean' ? v : undefined),
};

export function pickSafePrefs(body: Record<string, unknown>): Partial<UserProfilePrefs> {
  const patch: Record<string, unknown> = {};
  for (const [key, validate] of Object.entries(PREF_VALIDATORS)) {
    if (!(key in body)) continue;
    const validated = validate(body[key]);
    if (validated !== undefined) patch[key] = validated;
  }
  return patch as Partial<UserProfilePrefs>;
}

const USER_ROLES: UserRole[] = ['admin', 'moderator', 'member'];

export function createUserRoutes({
  jellyfin,
  sessions,
  profiles,
  anilistHistory,
  rewatches,
  keyLoader,
  requireAuth,
  requireAdmin,
  requireAdminOrMod,
}: UserRoutesDeps): Router {
  const router = Router();

  // Proxy Jellyfin user avatar (works cleanly without exposing Jellyfin port directly)
  router.get('/avatar/:userId', requireAuth, async (req, res) => {
    try {
      const upstream = await jellyfin.fetchAvatarStream(String(req.params.userId));
      if (!upstream.ok) {
        void upstream.body?.cancel().catch(() => {});
        res.status(upstream.status >= 500 ? 502 : 404).end();
        return;
      }
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=300');
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.send(buf);
    } catch {
      res.status(502).end();
    }
  });

  // Update signed-in user's personal profile preferences
  router.patch('/me/profile', requireAuth, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    try {
      const jfUser = await jellyfin.getUser(session.userId, session.jellyfinToken);
      const patch = pickSafePrefs((req.body || {}) as Record<string, unknown>);
      profiles.updatePrefs(session.userId, patch);
      res.json({ user: profiles.hydrate(jfUser) });
    } catch (err) {
      if (err instanceof JellyfinError && [401, 403, 404].includes(err.status)) {
        try {
          sessions.revoke(session.sessionId);
        } catch {
          // Ensure auth rejection still sends even if session storage write fails
        }
        res.clearCookie(SESSION_COOKIE, { path: '/' });
        res.status(401).json({ error: 'Not authenticated' });
        return;
      }
      const message = err instanceof Error ? err.message : 'Failed to update profile';
      res.status(500).json({ error: message });
    }
  });

  // Upload signed-in user's avatar directly into Jellyfin
  router.post('/me/avatar', requireAuth, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const { dataUrl } = req.body as { dataUrl?: string };
    const match = dataUrl?.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,(.+)$/);
    if (!match) {
      res.status(400).json({ error: 'Choose a PNG, JPEG or WebP picture' });
      return;
    }

    try {
      const contentType = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
      await jellyfin.uploadAvatar(session.userId, session.jellyfinToken, match[2], contentType);
      const jfUser = await jellyfin.getUser(session.userId, session.jellyfinToken);
      res.json({ user: profiles.hydrate(jfUser) });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Avatar upload failed';
      res.status(500).json({ error: message });
    }
  });

  // Update signed-in user's Jellyfin password directly
  router.post('/me/password', requireAuth, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const { currentPassword = '', newPassword = '' } = (req.body || {}) as {
      currentPassword?: string;
      newPassword?: string;
    };
    if (typeof newPassword !== 'string' || newPassword.length < 4) {
      res.status(400).json({ error: 'The new password needs at least 4 characters' });
      return;
    }

    try {
      await jellyfin.changePassword(
        session.userId,
        session.jellyfinToken,
        typeof currentPassword === 'string' ? currentPassword : '',
        newPassword
      );
      res.json({ ok: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update password';
      const status = /incorrect/i.test(message) ? 401 : 400;
      res.status(status).json({ error: message });
    }
  });

  // Remove signed-in user's avatar from Jellyfin
  router.delete('/me/avatar', requireAuth, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    try {
      await jellyfin.deleteAvatar(session.userId, session.jellyfinToken);
      const jfUser = await jellyfin.getUser(session.userId, session.jellyfinToken);
      res.json({ user: profiles.hydrate(jfUser) });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to clear avatar';
      res.status(500).json({ error: message });
    }
  });

  // Admin / Moderator: list Jellyfin users
  router.get('/', requireAdminOrMod, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    try {
      let list;
      if (session.isAdmin) {
        list = await jellyfin.listUsers(session.jellyfinToken);
      } else {
        try {
          list = await jellyfin.listUsers(session.jellyfinToken);
        } catch {
          let serverKey = keyLoader?.getKeys().jellyfin;
          if (!serverKey && typeof keyLoader?.ensureKeys === 'function') {
            serverKey = (await keyLoader.ensureKeys()).jellyfin;
          }
          if (!serverKey) {
            throw new Error('Server Jellyfin API key is not configured');
          }
          list = await jellyfin.listUsers(serverKey);
        }
      }
      res.json({ users: list.map((u) => profiles.hydrate(u)) });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to list users';
      res.status(500).json({ error: message });
    }
  });

  // Admin: create a new Jellyfin Watcher account
  router.post('/', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const { username, password = '', displayName } = req.body as {
      username?: string;
      password?: string;
      displayName?: string;
    };
    if (!username?.trim()) {
      res.status(400).json({ error: 'Username is required' });
      return;
    }
    if (typeof password !== 'string' || password.length < 4) {
      res.status(400).json({ error: 'The password needs at least 4 characters' });
      return;
    }

    try {
      const created = await jellyfin.createUser(
        req.session!.jellyfinToken,
        username.trim(),
        password
      );
      if (displayName?.trim() && displayName.trim() !== created.Name) {
        profiles.updatePrefs(created.Id, { displayName: displayName.trim() });
      }
      res.status(201).json({ user: profiles.hydrate(created) });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to create user';
      res.status(400).json({ error: message });
    }
  });

  // Admin: reset a Watcher's Jellyfin password
  router.post('/:userId/reset-password', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const userId = String(req.params.userId);
    const { newPassword = '' } = (req.body || {}) as { newPassword?: string };
    if (typeof newPassword !== 'string' || newPassword.length < 4) {
      res.status(400).json({ error: 'The new password needs at least 4 characters' });
      return;
    }

    try {
      await jellyfin.resetPassword(req.session!.jellyfinToken, userId, newPassword);
      sessions.revokeUser(userId);
      res.json({ ok: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to reset password';
      res.status(500).json({ error: message });
    }
  });

  // Admin: change another user's role
  router.patch('/:userId/role', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const userId = String(req.params.userId);
    const { role } = (req.body || {}) as { role?: UserRole };
    if (!role || !USER_ROLES.includes(role)) {
      res.status(400).json({ error: 'Invalid role' });
      return;
    }
    if (normalizeUserId(userId) === normalizeUserId(session.userId)) {
      res.status(400).json({ error: 'You cannot change your own role' });
      return;
    }

    try {
      const isAdmin = role === 'admin';
      const updated = await jellyfin.setUserAdmin(session.jellyfinToken, userId, isAdmin);
      sessions.updateUserAdminFlag(updated.Id, isAdmin);
      // Admins keep no stored role, so losing admin in Jellyfin later leaves a plain Watcher
      profiles.setRole(updated.Id, role === 'moderator' ? 'moderator' : 'member');
      res.json({ user: profiles.hydrate(updated) });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update role';
      res.status(502).json({ error: message });
    }
  });

  // Admin: delete a Jellyfin user
  router.delete('/:userId', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const userId = normalizeUserId(String(req.params.userId));
    if (userId === normalizeUserId(req.session!.userId)) {
      res.status(400).json({ error: 'Cannot delete the currently signed-in admin' });
      return;
    }

    try {
      await jellyfin.deleteUser(req.session!.jellyfinToken, userId);
      sessions.revokeUser(userId);
      profiles.deletePrefs(userId);
      anilistHistory?.delete(userId);
      rewatches?.delete(userId);
      res.json({ ok: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to delete user';
      res.status(500).json({ error: message });
    }
  });

  return router;
}
