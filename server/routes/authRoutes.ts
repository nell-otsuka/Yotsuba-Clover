import { Router } from 'express';
import { AuthenticatedRequest, SESSION_COOKIE } from '../middleware/auth.js';
import { JellyfinClient } from '../services/jellyfinClient.js';
import { SessionStore } from '../store/sessionStore.js';
import { UserProfileStore } from '../store/userProfileStore.js';

interface AuthRoutesDeps {
  jellyfin: JellyfinClient;
  sessions: SessionStore;
  profiles: UserProfileStore;
}

export function createAuthRoutes({ jellyfin, sessions, profiles }: AuthRoutesDeps): Router {
  const router = Router();

  router.get('/public-users', async (_req, res) => {
    try {
      const users = await jellyfin.getPublicUsers();
      res.json({
        users: users.map((u) => ({
          id: u.Id,
          username: u.Name,
          displayName: profiles.getPrefs(u.Id, Boolean(u.Policy?.IsAdministrator)).displayName || u.Name,
          hasPassword: Boolean(u.HasPassword),
          role: profiles.getRole(u.Id, Boolean(u.Policy?.IsAdministrator)),
          avatarUrl: u.PrimaryImageTag
            ? `/api/users/avatar/${encodeURIComponent(u.Id)}?tag=${encodeURIComponent(u.PrimaryImageTag)}`
            : undefined,
        })),
      });
    } catch {
      res.json({ users: [] });
    }
  });

  router.get('/me', async (req: AuthenticatedRequest, res) => {
    const sid = req.cookies?.[SESSION_COOKIE] as string | undefined;
    const session = sessions.get(sid);
    if (!session) {
      res.json({ user: null });
      return;
    }

    try {
      const jfUser = await jellyfin.getUser(session.userId, session.jellyfinToken);
      sessions.updateUserAdminFlag(session.userId, Boolean(jfUser.Policy?.IsAdministrator));
      res.json({ user: profiles.hydrate(jfUser) });
    } catch {
      sessions.revoke(sid);
      res.clearCookie(SESSION_COOKIE);
      res.json({ user: null });
    }
  });

  router.post('/login', async (req, res) => {
    const { username, password = '' } = req.body as { username?: string; password?: string };
    if (!username?.trim()) {
      res.status(400).json({ error: 'Username is required' });
      return;
    }

    try {
      const auth = await jellyfin.authenticateByName(username.trim(), password);
      const isAdmin = Boolean(auth.User.Policy?.IsAdministrator);
      const session = sessions.create({
        userId: auth.User.Id,
        username: auth.User.Name,
        isAdmin,
        jellyfinToken: auth.AccessToken,
      });

      res.cookie(SESSION_COOKIE, session.sessionId, {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 1000 * 60 * 60 * 24 * 30, // 30 days
      });

      res.json({ user: profiles.hydrate(auth.User) });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Login failed';
      res.status(401).json({ error: message });
    }
  });

  router.post('/logout', (req, res) => {
    const sid = req.cookies?.[SESSION_COOKIE] as string | undefined;
    sessions.revoke(sid);
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  return router;
}
