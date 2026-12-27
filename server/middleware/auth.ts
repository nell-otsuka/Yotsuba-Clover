import type { NextFunction, Request, Response } from 'express';
import { JellyfinClient, JellyfinError } from '../services/jellyfinClient.js';
import type { SessionStore } from '../store/sessionStore.js';
import type { UserProfileStore } from '../store/userProfileStore.js';
import type { SessionRecord } from '../types.js';

export const SESSION_COOKIE = 'yotsuba_session';
const SESSION_REVALIDATE_TTL_MS = 60_000;

export interface AuthenticatedRequest extends Request {
  session?: SessionRecord;
}

export function createAuthMiddleware(
  sessions: SessionStore,
  profiles: UserProfileStore,
  jellyfin?: JellyfinClient
) {
  const lastSessionCheck = new WeakMap<SessionRecord, number>();
  /** A page asks for many things at once, and one answer from Jellyfin is enough for all of them. */
  const checks = new WeakMap<SessionRecord, Promise<boolean>>();

  /** False when the account is gone. */
  const checkSession = async (
    session: SessionRecord,
    jellyfin: JellyfinClient
  ): Promise<boolean> => {
    const now = Date.now();
    const last = lastSessionCheck.get(session) ?? Date.parse(session.createdAt);
    if (Number.isFinite(last) && now - last < SESSION_REVALIDATE_TTL_MS) return true;

    try {
      const jfUser = await jellyfin.getUser(session.userId, session.jellyfinToken);
      const isAdmin = Boolean(jfUser.Policy?.IsAdministrator);
      lastSessionCheck.set(session, now);
      try {
        sessions.updateUserAdminFlag(session.userId, isAdmin);
      } catch {
        // Keep updated in-memory admin flag even if persisting to disk fails
      }
      session.isAdmin = isAdmin;
      return true;
    } catch (err) {
      if (err instanceof JellyfinError && [401, 403, 404].includes(err.status)) {
        try {
          sessions.revoke(session.sessionId);
        } catch {
          // Ensure auth rejection still sends even if session storage write fails
        }
        return false;
      }
      // Jellyfin does not answer, so the session stays, and nobody waits again for a while
      lastSessionCheck.set(session, now);
      return true;
    }
  };

  const revalidateSession = async (session: SessionRecord, res: Response): Promise<boolean> => {
    if (!jellyfin) return true;
    const running = checks.get(session) ?? checkSession(session, jellyfin);
    checks.set(session, running);
    const isValid = await running.finally(() => checks.delete(session));
    if (!isValid) {
      res.clearCookie(SESSION_COOKIE, { path: '/' });
      res.status(401).json({ error: 'Not authenticated' });
    }
    return isValid;
  };

  const authenticate = async (
    req: AuthenticatedRequest,
    res: Response
  ): Promise<SessionRecord | null> => {
    const sid = req.cookies?.[SESSION_COOKIE] as string | undefined;
    const session = sessions.get(sid);
    if (!session) {
      res.status(401).json({ error: 'Not authenticated' });
      return null;
    }
    const ok = await revalidateSession(session, res);
    if (!ok) return null;
    req.session = session;
    return session;
  };

  const requireAuth = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const session = await authenticate(req, res);
      if (!session) return;
      next();
    } catch (err) {
      next(err);
    }
  };

  const requireAdmin = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const session = await authenticate(req, res);
      if (!session) return;
      if (!session.isAdmin) {
        res.status(403).json({ error: 'Only admins can do this' });
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };

  const requireAdminOrMod = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const session = await authenticate(req, res);
      if (!session) return;
      if (profiles.getRole(session.userId, session.isAdmin) === 'member') {
        res.status(403).json({ error: 'Only admins and moderators can do this' });
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };

  return { requireAuth, requireAdmin, requireAdminOrMod };
}
