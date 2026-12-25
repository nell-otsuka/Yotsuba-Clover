import { Router } from 'express';
import { AuthenticatedRequest, SESSION_COOKIE } from '../middleware/auth.js';
import {
  DEFAULT_WATCH_THRESHOLDS,
  JellyfinClient,
  JellyfinError,
  resolveWatchThresholds,
} from '../services/jellyfinClient.js';
import { ServiceKeyLoader } from '../services/serviceKeyLoader.js';
import { HostInfoReader } from '../services/hostInfo.js';
import { SignInGuard } from '../services/signInGuard.js';
import { SessionStore } from '../store/sessionStore.js';
import { UserProfileStore } from '../store/userProfileStore.js';

interface AuthRoutesDeps {
  jellyfin: JellyfinClient;
  sessions: SessionStore;
  profiles: UserProfileStore;
  keyLoader?: ServiceKeyLoader;
  readHost: HostInfoReader;
}

export function createAuthRoutes({
  jellyfin,
  sessions,
  profiles,
  keyLoader,
  readHost,
}: AuthRoutesDeps): Router {
  const router = Router();
  const signInGuard = new SignInGuard();

  router.get('/me', async (req: AuthenticatedRequest, res) => {
    const sid = req.cookies?.[SESSION_COOKIE] as string | undefined;
    const session = sessions.get(sid);
    if (!session) {
      res.json({ user: null });
      return;
    }

    try {
      const [jfUser, watchThresholds, host] = await Promise.all([
        jellyfin.getUser(session.userId, session.jellyfinToken),
        resolveWatchThresholds(jellyfin, keyLoader, session.jellyfinToken),
        readHost(session.userId, session.jellyfinToken),
      ]);
      sessions.updateUserAdminFlag(session.userId, Boolean(jfUser.Policy?.IsAdministrator));
      res.json({ user: profiles.hydrate(jfUser), watchThresholds, host });
    } catch (err) {
      if (err instanceof JellyfinError && [401, 403, 404].includes(err.status)) {
        sessions.revoke(sid);
        res.clearCookie(SESSION_COOKIE);
        res.json({ user: null });
        return;
      }
      // Jellyfin is restarting or busy, which is no reason to sign anyone out
      res.json({
        user: profiles.hydrate({
          Id: session.userId,
          Name: session.username,
          Policy: { IsAdministrator: session.isAdmin },
        }),
        watchThresholds: { ...DEFAULT_WATCH_THRESHOLDS },
        host: await readHost(session.userId, session.jellyfinToken),
      });
    }
  });

  router.post('/login', async (req, res) => {
    const { username, password = '' } = req.body as { username?: unknown; password?: unknown };
    if (typeof username !== 'string' || typeof password !== 'string' || !username.trim()) {
      res.status(400).json({ error: 'Username is required' });
      return;
    }

    const name = username.trim();
    const attempt = signInGuard.begin(name);
    if (!attempt.allowed) {
      const minutes = Math.ceil(attempt.retryAfterSeconds / 60);
      res.set('Retry-After', String(attempt.retryAfterSeconds));
      res.status(429).json({
        error: `Too many wrong passwords. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`,
      });
      return;
    }

    try {
      const auth = await jellyfin.authenticateByName(name, password);
      signInGuard.succeed(name);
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

      const [watchThresholds, host] = await Promise.all([
        resolveWatchThresholds(jellyfin, keyLoader, auth.AccessToken),
        readHost(auth.User.Id, auth.AccessToken),
      ]);
      res.json({ user: profiles.hydrate(auth.User), watchThresholds, host });
    } catch (err) {
      if (err instanceof JellyfinError) {
        if (err.status === 401 || err.status === 403) {
          res.status(401).json({ error: 'Invalid username or password' });
          return;
        }
        signInGuard.cancel(name);
        res.status(502).json({ error: err.message });
        return;
      }
      signInGuard.cancel(name);
      res.status(503).json({ error: 'Media server is unreachable' });
    }
  });

  router.post('/logout', (req, res) => {
    const sid = req.cookies?.[SESSION_COOKIE] as string | undefined;
    const session = sessions.get(sid);
    sessions.revoke(sid);
    if (session) void jellyfin.signOut(session.jellyfinToken).catch(() => {});
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  return router;
}
