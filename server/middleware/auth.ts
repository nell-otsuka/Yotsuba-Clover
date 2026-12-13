import { NextFunction, Request, Response } from 'express';
import { SessionStore } from '../store/sessionStore.js';
import { UserProfileStore } from '../store/userProfileStore.js';
import { SessionRecord } from '../types.js';

export const SESSION_COOKIE = 'yotsuba_session';

export interface AuthenticatedRequest extends Request {
  session?: SessionRecord;
}

export function createAuthMiddleware(sessions: SessionStore, profiles: UserProfileStore) {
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
      if (!req.session?.isAdmin) {
        res.status(403).json({ error: 'Admin permission required' });
        return;
      }
      next();
    });
  };

  const requireAdminOrMod = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    requireAuth(req, res, () => {
      const session = req.session!;
      if (profiles.getRole(session.userId, session.isAdmin) === 'member') {
        res.status(403).json({ error: 'Moderator permission required' });
        return;
      }
      next();
    });
  };

  return { requireAuth, requireAdmin, requireAdminOrMod };
}
