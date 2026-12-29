import { Router } from 'express';
import type { RequestHandler, Response } from 'express';
import { SESSION_COOKIE } from '../middleware/auth.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { JellyfinError } from '../services/jellyfinClient.js';
import type { JellyfinClient } from '../services/jellyfinClient.js';
import { parseDataUrlImage, safeImageType } from '../services/remoteArtwork.js';
import type { ServiceKeyLoader } from '../services/serviceKeyLoader.js';
import type { AniListHistoryStore } from '../store/anilistHistoryStore.js';
import type { WaitingSaveStore } from '../store/waitingSaveStore.js';
import type { RewatchStore } from '../store/rewatchStore.js';
import type { SessionStore } from '../store/sessionStore.js';
import type { UserProfileStore } from '../store/userProfileStore.js';
import type {
  AccentId, JellyfinUserDto, SavedRoom, SessionRecord, SubtitleSize, UserProfilePrefs, UserRole,
} from '../types.js';
import { normalizeUserId } from '../utils/userId.js';

interface UserRoutesDeps {
  jellyfin: JellyfinClient;
  sessions: SessionStore;
  profiles: UserProfileStore;
  anilistHistory?: AniListHistoryStore;
  rewatches?: RewatchStore;
  waitingSaves?: WaitingSaveStore;
  keyLoader?: ServiceKeyLoader;
  requireAuth: RequestHandler;
  requireAdmin: RequestHandler;
  requireAdminOrMod: RequestHandler;
}

const ACCENTS: readonly AccentId[] = ['white', 'sakura', 'ice', 'emerald', 'amber', 'crimson', 'violet'];
const DEFAULT_PLAYERS = ['web', 'mpv'] as const;
const PREFERRED_SUBS = ['on', 'off'] as const;
const SUBTITLE_SIZES: readonly SubtitleSize[] = ['small', 'normal', 'large', 'xlarge'];
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
const MAX_DISPLAY_NAME_LEN = 64;
const MAX_SYNCPLAY_SERVER_LEN = 255;
const MAX_ROOM_NAME_LEN = 128;
const MAX_SAVED_ROOMS = 20;
const MIN_POPUP_LIMIT = 1;
const MAX_POPUP_LIMIT = 10;
const USER_ROLES: UserRole[] = ['admin', 'moderator', 'member'];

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
    typeof obj.fullscreen !== 'boolean' || typeof obj.cinema !== 'boolean' ||
    typeof obj.normal !== 'boolean' || typeof obj.maxMessages !== 'number' ||
    !Number.isFinite(obj.maxMessages)
  ) {
    return undefined;
  }
  const rounded = Math.round(obj.maxMessages);
  if (rounded < MIN_POPUP_LIMIT || rounded > MAX_POPUP_LIMIT) return undefined;
  return { fullscreen: obj.fullscreen, cinema: obj.cinema, normal: obj.normal, maxMessages: rounded };
}

const isBool = (v: unknown) => (typeof v === 'boolean' ? v : undefined);
const isOneOf = <T extends string>(list: readonly T[]) => (v: unknown) =>
  typeof v === 'string' && list.includes(v as T) ? v : undefined;
const isTrimmedMax = (max: number) => (v: unknown) =>
  typeof v === 'string' && v.trim().length <= max ? v.trim() : undefined;

const PREF_VALIDATORS: Record<string, PrefValidator> = {
  displayName: isTrimmedMax(MAX_DISPLAY_NAME_LEN),
  accent: isOneOf(ACCENTS),
  detailBackdrop: isBool,
  defaultPlayer: isOneOf(DEFAULT_PLAYERS),
  preferredSubs: isOneOf(PREFERRED_SUBS),
  subtitleSize: isOneOf(SUBTITLE_SIZES),
  subtitleHonorifics: isBool,
  subtitleSoundDescriptions: isBool,
  autoPlay: isBool,
  autoSkipSegments: isBool,
  skipRecaps: isBool,
  autoNext: isBool,
  seekThumbnails: isBool,
  syncplayEnabled: isBool,
  syncplayServer: isTrimmedMax(MAX_SYNCPLAY_SERVER_LEN),
  syncplayAutoReady: isBool,
  chatColor: (v) => (typeof v === 'string' && HEX_COLOR_RE.test(v) ? v.toLowerCase() : undefined),
  chatPopupModes: validateChatPopupModes,
  chatSound: isBool,
  chatSoundVolume: (v) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.max(0, Math.round(v))) : undefined,
  lastSyncplayRoom: (v) => {
    if (typeof v !== 'string') return undefined;
    const trimmed = v.trim();
    return trimmed.length > 0 && trimmed.length <= MAX_ROOM_NAME_LEN ? trimmed : undefined;
  },
  savedSyncplayRooms: validateSavedRooms,
  anilistAutoSync: isBool,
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

async function runUserAction(res: Response, work: () => Promise<void>, fallback: string, status = 500) {
  try {
    await work();
  } catch (err) {
    res.status(status).json({ error: err instanceof Error ? err.message : fallback });
  }
}

function isValidPassword(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 4;
}

async function sendAvatarStream(jellyfin: JellyfinClient, userId: string, res: Response): Promise<void> {
  try {
    const upstream = await jellyfin.fetchAvatarStream(userId);
    const contentType = safeImageType(upstream.headers.get('content-type'));
    if (!upstream.ok || !contentType) {
      void upstream.body?.cancel().catch(() => {});
      const status = upstream.status >= 500 ? 502 : 404;
      res.status(status).end();
      return;
    }
    const payload = Buffer.from(await upstream.arrayBuffer());
    res.set({ 'Content-Type': contentType, 'Cache-Control': 'public, max-age=300' }).send(payload);
  } catch {
    res.status(502).end();
  }
}

async function listUsersForSession(
  deps: Pick<UserRoutesDeps, 'jellyfin' | 'keyLoader'>,
  session: SessionRecord
): Promise<JellyfinUserDto[]> {
  if (session.isAdmin) return deps.jellyfin.listUsers(session.jellyfinToken);
  try {
    return await deps.jellyfin.listUsers(session.jellyfinToken);
  } catch {
    let serverKey = deps.keyLoader?.getKeys().jellyfin;
    if (!serverKey && typeof deps.keyLoader?.ensureKeys === 'function') {
      serverKey = (await deps.keyLoader.ensureKeys()).jellyfin;
    }
    if (!serverKey) throw new Error('Server Jellyfin API key is not configured');
    return deps.jellyfin.listUsers(serverKey);
  }
}

function handleProfileError(res: Response, sessions: SessionStore, session: SessionRecord, err: unknown) {
  if (err instanceof JellyfinError && [401, 403, 404].includes(err.status)) {
    try {
      sessions.revoke(session.sessionId);
    } catch {
      // Ensure auth rejection still sends even if session storage write fails
    }
    res.clearCookie(SESSION_COOKIE, { path: '/' }).status(401).json({ error: 'Not authenticated' });
    return;
  }
  res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update profile' });
}

function registerAvatarAndProfileRoutes(router: Router, deps: UserRoutesDeps): void {
  const { jellyfin, sessions, profiles, requireAuth } = deps;
  const mutateOwnAvatar = (res: Response, session: SessionRecord, change: () => Promise<void>, fallback: string) =>
    runUserAction(
      res,
      async () => {
        await change();
        const jfUser = await jellyfin.getUser(session.userId, session.jellyfinToken);
        res.json({ user: profiles.hydrate(jfUser) });
      },
      fallback
    );

  // Proxy Jellyfin user avatar without exposing the Jellyfin port directly
  router.get('/avatar/:userId', requireAuth, (req, res) =>
    sendAvatarStream(jellyfin, String(req.params.userId), res)
  );

  router.patch('/me/profile', requireAuth, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    try {
      const jfUser = await jellyfin.getUser(session.userId, session.jellyfinToken);
      profiles.updatePrefs(session.userId, pickSafePrefs((req.body || {}) as Record<string, unknown>));
      res.json({ user: profiles.hydrate(jfUser) });
    } catch (err) {
      handleProfileError(res, sessions, session, err);
    }
  });

  router.post('/me/avatar', requireAuth, async (req: AuthenticatedRequest, res) => {
    const picture = parseDataUrlImage((req.body as { dataUrl?: unknown }).dataUrl, MAX_AVATAR_BYTES);
    if (!picture) {
      res.status(400).json({ error: 'Choose a PNG, JPEG or WebP picture under 5 MB' });
      return;
    }
    const session = req.session!;
    await mutateOwnAvatar(
      res, session,
      () =>
        jellyfin.uploadAvatar(
          session.userId, session.jellyfinToken, picture.buffer.toString('base64'), picture.contentType
        ),
      'Avatar upload failed'
    );
  });

  router.delete('/me/avatar', requireAuth, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    await mutateOwnAvatar(res, session, () => jellyfin.deleteAvatar(session.userId, session.jellyfinToken), 'Failed to clear avatar');
  });
}

function registerPasswordRoute(router: Router, deps: UserRoutesDeps): void {
  router.post('/me/password', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const { currentPassword = '', newPassword = '' } = (req.body || {}) as {
      currentPassword?: string;
      newPassword?: string;
    };
    if (!isValidPassword(newPassword)) {
      res.status(400).json({ error: 'The new password needs at least 4 characters' });
      return;
    }
    try {
      await deps.jellyfin.changePassword(
        session.userId, session.jellyfinToken,
        typeof currentPassword === 'string' ? currentPassword : '', newPassword
      );
      res.json({ ok: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update password';
      res.status(/incorrect/i.test(message) ? 401 : 400).json({ error: message });
    }
  });
}

function registerUserReadAndCreateRoutes(router: Router, deps: UserRoutesDeps): void {
  const { jellyfin, profiles, requireAdmin, requireAdminOrMod } = deps;

  router.get('/', requireAdminOrMod, (req: AuthenticatedRequest, res) =>
    runUserAction(
      res,
      async () => {
        const list = await listUsersForSession(deps, req.session!);
        res.json({
          users: list.map((u) => {
            // Rooms can hold a password, which only concerns the person who saved them
            const { savedSyncplayRooms, lastSyncplayRoom, ...user } = profiles.hydrate(u);
            const isOwn = u.Id === req.session!.userId;
            return isOwn ? { ...user, savedSyncplayRooms, lastSyncplayRoom } : user;
          }),
        });
      },
      'Failed to list users'
    )
  );

  router.post('/', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const { username, password = '', displayName } = (req.body || {}) as {
      username?: unknown; password?: unknown; displayName?: unknown;
    };
    const cleanUsername = typeof username === 'string' ? username.trim() : '';
    const cleanDisplayName = typeof displayName === 'string' ? displayName.trim() : '';
    if (!cleanUsername) {
      res.status(400).json({ error: 'Username is required' });
      return;
    }
    if (!isValidPassword(password)) {
      res.status(400).json({ error: 'The password needs at least 4 characters' });
      return;
    }
    await runUserAction(
      res,
      async () => {
        const created = await jellyfin.createUser(req.session!.jellyfinToken, cleanUsername, password);
        if (cleanDisplayName && cleanDisplayName !== created.Name) {
          profiles.updatePrefs(created.Id, { displayName: cleanDisplayName });
        }
        res.status(201).json({ user: profiles.hydrate(created) });
      },
      'Failed to create user', 400
    );
  });
}

function registerUserManageRoutes(router: Router, deps: UserRoutesDeps): void {
  const { jellyfin, sessions, profiles, anilistHistory, rewatches, waitingSaves, requireAdmin } = deps;

  router.post('/:userId/reset-password', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const userId = String(req.params.userId);
    const { newPassword = '' } = (req.body || {}) as { newPassword?: string };
    if (!isValidPassword(newPassword)) {
      res.status(400).json({ error: 'The new password needs at least 4 characters' });
      return;
    }
    await runUserAction(
      res,
      async () => {
        await jellyfin.resetPassword(req.session!.jellyfinToken, userId, newPassword);
        sessions.revokeUser(userId);
        res.json({ ok: true });
      },
      'Failed to reset password'
    );
  });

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
    await runUserAction(
      res,
      async () => {
        const isAdmin = role === 'admin';
        const updated = await jellyfin.setUserAdmin(session.jellyfinToken, userId, isAdmin);
        sessions.updateUserAdminFlag(updated.Id, isAdmin);
        // Admins keep no stored role, so losing admin in Jellyfin later leaves a plain Watcher
        profiles.setRole(updated.Id, role === 'moderator' ? 'moderator' : 'member');
        res.json({ user: profiles.hydrate(updated) });
      },
      'Failed to update role', 502
    );
  });

  router.delete('/:userId', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const userId = normalizeUserId(String(req.params.userId));
    if (userId === normalizeUserId(req.session!.userId)) {
      res.status(400).json({ error: 'Cannot delete the currently signed-in admin' });
      return;
    }
    await runUserAction(
      res,
      async () => {
        await jellyfin.deleteUser(req.session!.jellyfinToken, userId);
        sessions.revokeUser(userId);
        profiles.deletePrefs(userId);
        anilistHistory?.delete(userId);
        rewatches?.delete(userId);
        waitingSaves?.delete(userId);
        res.json({ ok: true });
      },
      'Failed to delete user'
    );
  });
}

export function createUserRoutes(deps: UserRoutesDeps): Router {
  const router = Router();
  registerAvatarAndProfileRoutes(router, deps);
  registerPasswordRoute(router, deps);
  registerUserReadAndCreateRoutes(router, deps);
  registerUserManageRoutes(router, deps);
  return router;
}
