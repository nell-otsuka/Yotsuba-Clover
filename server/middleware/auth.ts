import { NextFunction, Request, Response } from 'express';
import { SessionStore } from '../store/sessionStore.js';
import { SessionRecord } from '../types.js';

export const SESSION_COOKIE = 'mieru_session';

export interface AuthenticatedRequest extends Request {
  session?: SessionRecord;
}

export function createAuthMiddleware(sessions: SessionStore) {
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

  return { requireAuth, requireAdmin };
}
