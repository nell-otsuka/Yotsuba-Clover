import { NextFunction, Request, Response } from 'express';
import { JellyfinClient, JellyfinError } from '../services/jellyfinClient.js';
import { SessionStore } from '../store/sessionStore.js';
import { UserProfileStore } from '../store/userProfileStore.js';
import { SessionRecord } from '../types.js';

export const SESSION_COOKIE = 'yotsuba_session';
const ADMIN_REVALIDATE_TTL_MS = 60_000;

export interface AuthenticatedRequest extends Request {
  session?: SessionRecord;
}

export function createAuthMiddleware(
  sessions: SessionStore,
  profiles: UserProfileStore,
  jellyfin?: JellyfinClient
) {
  const lastAdminCheck = new WeakMap<SessionRecord, number>();

  const revalidateAdmin = async (
    session: SessionRecord,
    res: Response
  ): Promise<boolean> => {
    if (!jellyfin) return true;
    const now = Date.now();
    const last = lastAdminCheck.get(session) ?? Date.parse(session.createdAt);
    if (Number.isFinite(last) && now - last < ADMIN_REVALIDATE_TTL_MS) return true;

    try {
      const jfUser = await jellyfin.getUser(session.userId, session.jellyfinToken);
      const isAdmin = Boolean(jfUser.Policy?.IsAdministrator);
      sessions.updateUserAdminFlag(session.userId, isAdmin);
      session.isAdmin = isAdmin;
      lastAdminCheck.set(session, now);
      return true;
    } catch (err) {
      if (err instanceof JellyfinError && [401, 403, 404].includes(err.status)) {
        sessions.revoke(session.sessionId);
        res.clearCookie(SESSION_COOKIE, { path: '/' });
        res.status(401).json({ error: 'Not authenticated' });
        return false;
      }
      // Jellyfin is temporarily unavailable; keep the cached role for now
      return true;
    }
  };

  const requireAuth = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const sid = req.cookies?.[SESSION_COOKIE] as string | undefined;
    const session = sessions.get(sid);
    if (!session) {
      res.status(401).json({ error: 'Not authenticated' });
      return;
    }
    req.session = session;
    next();
  };

  const requireAdmin = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    requireAuth(req, res, () => {
      const session = req.session!;
      void revalidateAdmin(session, res).then((ok) => {
        if (!ok) return;
        if (!session.isAdmin) {
          res.status(403).json({ error: 'Admin permission required' });
          return;
        }
        next();
      });
    });
  };

  const requireAdminOrMod = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    requireAuth(req, res, () => {
      const session = req.session!;
      void revalidateAdmin(session, res).then((ok) => {
        if (!ok) return;
        if (profiles.getRole(session.userId, session.isAdmin) === 'member') {
          res.status(403).json({ error: 'Moderator permission required' });
          return;
        }
        next();
      });
    });
  };

  return { requireAuth, requireAdmin, requireAdminOrMod };
}
