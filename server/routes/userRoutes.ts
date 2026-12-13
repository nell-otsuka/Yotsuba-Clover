import { RequestHandler, Router } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { JellyfinClient } from '../services/jellyfinClient.js';
import { SessionStore } from '../store/sessionStore.js';
import { UserProfileStore } from '../store/userProfileStore.js';
import { UserProfilePrefs, UserRole } from '../types.js';

interface UserRoutesDeps {
  jellyfin: JellyfinClient;
  sessions: SessionStore;
  profiles: UserProfileStore;
  requireAuth: RequestHandler;
  requireAdmin: RequestHandler;
  requireAdminOrMod: RequestHandler;
}

const ALLOWED_PREF_KEYS: (keyof UserProfilePrefs)[] = [
  'displayName',
  'accent',
  'detailBackdrop',
  'defaultPlayer',
  'preferredSubs',
  'subtitleSize',
  'subtitleHonorifics',
  'autoPlay',
  'autoSkipSegments',
  'autoNext',
  'seekThumbnails',
  'syncplayEnabled',
  'syncplayServer',
  'syncplayRoom',
  'syncplayAutoReady',
  'anilistConnected',
  'anilistUsername',
  'anilistAutoSync',
  'anilistThresholdPct',
];

function pickSafePrefs(body: Record<string, unknown>): Partial<UserProfilePrefs> {
  const patch: Record<string, unknown> = {};
  for (const key of ALLOWED_PREF_KEYS) {
    if (key in body) patch[key] = body[key];
  }
  return patch as Partial<UserProfilePrefs>;
}

const USER_ROLES: UserRole[] = ['admin', 'moderator', 'member'];

/** Jellyfin accepts user ids with or without dashes and in any case. */
function normalizeUserId(id: string): string {
  return id.replace(/-/g, '').toLowerCase();
}

export function createUserRoutes({
  jellyfin,
  sessions,
  profiles,
  requireAuth,
  requireAdmin,
  requireAdminOrMod,
}: UserRoutesDeps): Router {
  const router = Router();

  // Proxy Jellyfin user avatar (works cleanly without exposing Jellyfin port directly)
  router.get('/avatar/:userId', async (req, res) => {
    try {
      const upstream = await jellyfin.fetchAvatarStream(req.params.userId);
      if (!upstream.ok) {
        res.status(404).end();
        return;
      }
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=300');
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.send(buf);
    } catch {
      res.status(404).end();
    }
  });

  // Update signed-in user's personal Mieru profile preferences
  router.patch('/me/profile', requireAuth, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    try {
      const patch = pickSafePrefs((req.body || {}) as Record<string, unknown>);
      profiles.updatePrefs(session.userId, patch);
      const jfUser = await jellyfin.getUser(session.userId, session.jellyfinToken);
      res.json({ user: profiles.hydrate(jfUser) });
    } catch (err) {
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
      res.status(400).json({ error: 'Expected base64 PNG, JPEG, or WebP data URL' });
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
      res.status(400).json({ error: 'New password must be at least 4 characters' });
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
      // A Moderator's own token may be refused the full list, so fall back to the public one
      const list = session.isAdmin
        ? await jellyfin.listUsers(session.jellyfinToken)
        : await jellyfin
            .listUsers(session.jellyfinToken)
            .catch(() => jellyfin.getPublicUsers());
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
      res.status(400).json({ error: 'New password must be at least 4 characters' });
      return;
    }

    try {
      await jellyfin.resetPassword(req.session!.jellyfinToken, userId, newPassword);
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
      profiles.deletePrefs(userId);
      res.json({ ok: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to delete user';
      res.status(500).json({ error: message });
    }
  });

  return router;
}
