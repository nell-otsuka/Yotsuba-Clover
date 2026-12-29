import { Router } from 'express';
import type { RequestHandler, Response } from 'express';
import { SESSION_COOKIE } from '../middleware/auth.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import type { AniListClient } from '../services/anilistClient.js';
import type { AniListFinder } from '../services/anilistFinder.js';
import type { AniListHistory } from '../services/anilistHistory.js';
import {
  connectAniList,
  disconnectAniList,
  isOwnEntry,
  removeManualEntry,
  saveManualEntryEdit,
  scrobbleWatchedEpisode,
} from '../services/anilistEntryOps.js';
import { resolveMatch, saveUserMatch } from '../services/anilistOperations.js';
import type { AniListOpsDeps } from '../services/anilistOperations.js';
import {
  MATCH_KEY,
  parseMatchPutInput,
  PART_KEY,
  readEdit,
  readItemId,
  readLegacyKey,
  readMatchQuery,
} from '../services/anilistQuery.js';
import { AniListApiError } from '../services/anilistRequest.js';
import type { AniListSignIn } from '../services/anilistSignIn.js';
import type { Rewatches } from '../services/rewatches.js';
import type { WatchedSaves } from '../services/watchedSaves.js';
import type { SessionStore } from '../store/sessionStore.js';
import type { UserProfileStore } from '../store/userProfileStore.js';

/** Points at an approved AniList account that waits for a yes in this browser. */
const TICKET_COOKIE = 'yotsuba_anilist';

interface AniListRoutesDeps {
  anilist: AniListClient;
  profiles: UserProfileStore;
  history: AniListHistory;
  rewatches: Rewatches;
  saves: WatchedSaves;
  sessions: Pick<SessionStore, 'get'>;
  signIn: AniListSignIn;
  finder: AniListFinder;
  requireAuth: RequestHandler;
  getClientId?: () => string;
}

interface RouteHelpers {
  tokenFor: (req: AuthenticatedRequest, res: Response) => string | null;
  /** Keeps which connection a request started with. */
  noteToken: (req: AuthenticatedRequest, token: string) => void;
  handleError: (req: AuthenticatedRequest, res: Response, err: unknown, fallback: string) => void;
  readSavedId: (req: AuthenticatedRequest, res: Response) => number | null;
}

function createRouteHelpers(deps: AniListRoutesDeps): RouteHelpers {
  const usedTokens = new WeakMap<AuthenticatedRequest, string>();
  const noteToken = (req: AuthenticatedRequest, token: string) => void usedTokens.set(req, token);
  return {
    noteToken,
    tokenFor(req, res) {
      const prefs = deps.profiles.getPrefs(req.session!.userId);
      if (!prefs.anilistConnected || !prefs.anilistToken) {
        res.status(409).json({ error: 'AniList is not connected' });
        return null;
      }
      noteToken(req, prefs.anilistToken);
      return prefs.anilistToken;
    },
    handleError(req, res, err, fallback) {
      if (err instanceof AniListApiError && err.status === 401) {
        const { anilistToken } = deps.profiles.getPrefs(req.session!.userId);
        const used = usedTokens.get(req);
        if (anilistToken && used && used !== anilistToken) {
          // AniList refused the old connection, not the one made meanwhile
          res.status(409).json({ error: 'AniList was connected again. Try once more.' });
          return;
        }
        disconnectAniList(deps, req.session!.userId);
        res.status(401).json({
          error: 'AniList signed you out. Connect it again in Settings.',
          tokenExpired: true,
        });
        return;
      }
      const message = err instanceof Error ? err.message : fallback;
      if (err instanceof AniListApiError) {
        res.status(err.status === 429 ? 429 : 502).json({ error: message });
        return;
      }
      console.error('[anilist] failed in Yotsuba:', err);
      res.status(500).json({ error: message });
    },
    readSavedId(req, res) {
      const mediaId = Number(req.params.mediaId);
      const key = (req.body as { key?: unknown } | undefined)?.key ?? req.query.key;
      if (mediaId > 0 && isOwnEntry(deps.profiles, req.session!.userId, mediaId, key)) return mediaId;
      res.status(404).json({ error: 'Confirm the AniList entry first' });
      return null;
    },
  };
}

function registerWaitingRoutes(router: Router, deps: AniListRoutesDeps, ops: AniListOpsDeps): void {
  const { profiles, sessions, signIn } = deps;
  const findWaiting = (req: AuthenticatedRequest, res: Response) => {
    const ticket = req.cookies?.[TICKET_COOKIE] as string | undefined;
    const account = signIn.getWaiting(ticket);
    const session = account && sessions.get(account.sessionId);
    if (ticket && account && session) return { ticket, account, session };
    res.status(404).json({ error: 'This took too long. Start again in Yotsuba.' });
    return null;
  };

  router.get('/waiting', (req, res) => {
    const found = findWaiting(req, res);
    if (!found) return;
    res.json({
      anilistName: found.account.anilistName,
      username: profiles.getPrefs(found.session.userId).displayName || found.session.username,
    });
  });

  router.post('/waiting', async (req, res) => {
    const found = findWaiting(req, res);
    if (!found) return;
    signIn.stopWaiting(found.ticket);
    res.clearCookie(TICKET_COOKIE, { path: '/api/anilist' });
    await connectAniList(ops, found.account.userId, found.account.token, found.account.anilistName);
    res.json({ ok: true });
  });
}

function registerAuthRoutes(router: Router, deps: AniListRoutesDeps, ops: AniListOpsDeps): void {
  const { anilist, profiles, sessions, signIn, requireAuth, getClientId = () => '' } = deps;

  router.get('/config', requireAuth, (req: AuthenticatedRequest, res) => {
    const cleanId = getClientId();
    const prefs = profiles.getPrefs(req.session!.userId);
    res.json({
      username: prefs.anilistConnected ? (prefs.anilistUsername ?? null) : null,
      signsIn: signIn.isOn(),
      authorizeUrl: cleanId
        ? `https://anilist.co/api/v2/oauth/authorize?client_id=${encodeURIComponent(cleanId)}&response_type=token`
        : null,
    });
  });

  router.post('/sign-in', requireAuth, (req: AuthenticatedRequest, res) => {
    if (!signIn.isOn()) {
      res.status(409).json({ error: 'Signing in on AniList is not set up' });
      return;
    }
    res.json(signIn.start(req.session!));
  });

  router.get('/return', async (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const request = signIn.take(req.query.state);
    const session = request && sessions.get(request.sessionId);
    if (!session) {
      res.redirect('/connect-anilist?problem=expired');
      return;
    }
    const isHere = sessions.get(req.cookies?.[SESSION_COOKIE])?.userId === session.userId;
    if (typeof req.query.code !== 'string') {
      res.redirect(isHere ? '/settings/anilist' : '/connect-anilist?problem=cancelled');
      return;
    }
    try {
      const token = await signIn.getToken(req.query.code);
      const { name } = await anilist.getViewer(token);
      if (isHere) {
        await connectAniList(ops, session.userId, token, name);
        res.redirect('/settings/anilist');
        return;
      }
      // Finish in another browser only after the user confirms whose account it belongs to
      const ticket = signIn.wait({ sessionId: session.sessionId, userId: session.userId, token, anilistName: name });
      res.cookie(TICKET_COOKIE, ticket, { httpOnly: true, sameSite: 'strict', path: '/api/anilist' });
      res.redirect('/connect-anilist');
    } catch (err) {
      console.warn('[anilist] sign-in failed:', err instanceof Error ? err.message : err);
      res.redirect('/connect-anilist?problem=failed');
    }
  });

  registerWaitingRoutes(router, deps, ops);

  router.post('/connect', requireAuth, async (req: AuthenticatedRequest, res) => {
    const rawToken = (req.body as { token?: unknown } | undefined)?.token;
    const cleanToken = typeof rawToken === 'string' ? rawToken.trim() : '';
    if (!cleanToken) {
      res.status(400).json({ error: 'AniList access token is required' });
      return;
    }
    try {
      res.json({ ok: true, username: await connectAniList(ops, req.session!.userId, cleanToken) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid AniList token' });
    }
  });

  router.post('/disconnect', requireAuth, (req: AuthenticatedRequest, res) => {
    disconnectAniList(ops, req.session!.userId);
    res.json({ ok: true });
  });
}

function registerHistoryRoutes(
  router: Router,
  deps: AniListRoutesDeps,
  helpers: RouteHelpers
): void {
  router.get('/history', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    if (!helpers.tokenFor(req, res)) return;
    try {
      res.json(await deps.history.getOverview(req.session!));
    } catch (err) {
      helpers.handleError(req, res, err, 'AniList does not answer');
    }
  });

  router.put('/history', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    const { isOn, takeBack } = req.body as { isOn?: unknown; takeBack?: unknown };
    if (typeof isOn !== 'boolean') {
      res.status(400).json({ error: 'Invalid choice' });
      return;
    }
    if (isOn && !helpers.tokenFor(req, res)) return;
    try {
      if (isOn) await deps.history.turnOn(req.session!);
      else await deps.history.turnOff(req.session!, takeBack === true);
      res.json({ ok: true });
    } catch (err) {
      helpers.handleError(req, res, err, 'AniList does not answer');
    }
  });
}

function registerMatchRoutes(
  router: Router,
  deps: AniListRoutesDeps,
  ops: AniListOpsDeps,
  helpers: RouteHelpers
): void {
  router.post('/match', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    const token = helpers.tokenFor(req, res);
    if (!token) return;
    const query = readMatchQuery(req.body);
    if (!query) {
      res.status(400).json({ error: 'Invalid title' });
      return;
    }
    try {
      res.json(await resolveMatch(ops, req.session!.userId, token, query, req.body.fromCopy === true));
    } catch (err) {
      helpers.handleError(req, res, err, 'AniList does not answer');
    }
  });

  router.get('/search', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    const token = helpers.tokenFor(req, res);
    if (!token) return;
    const q = String(req.query.q || '').trim().slice(0, 200);
    if (!q) {
      res.json({ results: [] });
      return;
    }
    try {
      res.json({ results: await deps.anilist.searchAnime(token, q) });
    } catch (err) {
      helpers.handleError(req, res, err, 'AniList does not answer');
    }
  });

  router.put('/match', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    const token = helpers.tokenFor(req, res);
    if (!token) return;
    const input = parseMatchPutInput((req.body || {}) as Record<string, unknown>);
    if (!input) {
      res.status(400).json({ error: 'Invalid match' });
      return;
    }
    try {
      await saveUserMatch(ops, req.session!.userId, token, input);
      res.json({ ok: true });
    } catch (err) {
      helpers.handleError(req, res, err, 'AniList does not answer');
    }
  });

  router.delete('/matches/:key', deps.requireAuth, (req: AuthenticatedRequest, res) => {
    const key = String(req.params.key);
    if (!PART_KEY.test(key)) {
      res.status(400).json({ error: 'Invalid match' });
      return;
    }
    const legacyKey = readLegacyKey(key, req.query.legacyKey);
    deps.profiles.removeAniListMatch(req.session!.userId, key);
    if (legacyKey) deps.profiles.removeAniListMatch(req.session!.userId, legacyKey);
    res.json({ ok: true });
  });
}

function registerEntryRoutes(
  router: Router,
  deps: AniListRoutesDeps,
  ops: AniListOpsDeps,
  helpers: RouteHelpers
): void {
  router.put('/entries/:mediaId', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    const token = helpers.tokenFor(req, res);
    const mediaId = token && helpers.readSavedId(req, res);
    if (!token || !mediaId) return;
    const edit = readEdit(req.body);
    if (!edit) {
      res.status(400).json({ error: 'Invalid entry' });
      return;
    }
    try {
      const entry = await saveManualEntryEdit(ops, req.session!, token, {
        mediaId,
        edit,
        itemId: readItemId(req.body.itemId),
        body: req.body as Record<string, unknown>,
      });
      res.json({ entry });
    } catch (err) {
      helpers.handleError(req, res, err, 'AniList does not answer');
    }
  });

  router.delete('/entries/:mediaId', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    const token = helpers.tokenFor(req, res);
    const mediaId = token && helpers.readSavedId(req, res);
    if (!token || !mediaId) return;
    try {
      await removeManualEntry(ops, req.session!, token, mediaId, req.query as Record<string, unknown>);
      res.json({ entry: null });
    } catch (err) {
      helpers.handleError(req, res, err, 'AniList does not answer');
    }
  });

  router.post('/scrobble', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    const userId = req.session!.userId;
    const prefs = deps.profiles.getPrefs(userId);
    const { key, legacyKey, episodeNumber, isMovie, manual } = (req.body || {}) as {
      key?: unknown;
      legacyKey?: unknown;
      episodeNumber?: unknown;
      isMovie?: unknown;
      manual?: unknown;
    };
    if (!prefs.anilistConnected || !prefs.anilistToken || (!manual && !prefs.anilistAutoSync)) {
      res.json({ skipped: true });
      return;
    }
    if (typeof key !== 'string' || !MATCH_KEY.test(key)) {
      res.status(400).json({ error: 'Invalid title' });
      return;
    }
    const epNum = isMovie ? 1 : Number(episodeNumber);
    if (!Number.isInteger(epNum) || epNum <= 0) {
      res.status(400).json({ error: 'Invalid episode number' });
      return;
    }
    helpers.noteToken(req, prefs.anilistToken);
    try {
      const result = await scrobbleWatchedEpisode(ops, userId, {
        key,
        legacyKey: readLegacyKey(key, legacyKey),
        episodeNumber: epNum,
        isMovie: Boolean(isMovie),
      });
      res.json(result ? { ok: true, result } : { skipped: true });
    } catch (err) {
      helpers.handleError(req, res, err, 'AniList scrobble failed');
    }
  });
}

export function createAniListRoutes(deps: AniListRoutesDeps): Router {
  const router = Router();
  const { anilist, profiles, history, rewatches, saves, finder } = deps;
  const ops: AniListOpsDeps = { anilist, profiles, history, rewatches, saves, finder };
  const helpers = createRouteHelpers(deps);
  registerAuthRoutes(router, deps, ops);
  registerHistoryRoutes(router, deps, helpers);
  registerMatchRoutes(router, deps, ops, helpers);
  registerEntryRoutes(router, deps, ops, helpers);
  return router;
}
