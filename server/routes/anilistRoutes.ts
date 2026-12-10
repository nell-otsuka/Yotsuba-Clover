import { RequestHandler, Router } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { AniListClient } from '../services/anilistClient.js';
import { UserProfileStore } from '../store/userProfileStore.js';

interface AniListRoutesDeps {
  anilist: AniListClient;
  profiles: UserProfileStore;
  requireAuth: RequestHandler;
  anilistClientId?: string;
}

export function createAniListRoutes({
  anilist,
  profiles,
  requireAuth,
  anilistClientId = '',
}: AniListRoutesDeps): Router {
  const router = Router();

  // Public (non-secret) OAuth2 authorize link built from server ANILIST_CLIENT_ID
  router.get('/config', requireAuth, (_req, res) => {
    const cleanId = anilistClientId.trim();
    res.json({
      clientId: cleanId || null,
      authorizeUrl: cleanId
        ? `https://anilist.co/api/v2/oauth/authorize?client_id=${encodeURIComponent(cleanId)}&response_type=token`
        : null,
    });
  });

  // Connect personal AniList OAuth token (verified live via GraphQL Viewer query)
  router.post('/connect', requireAuth, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const { token } = req.body as { token?: string };
    const cleanToken = token?.trim();
    if (!cleanToken) {
      res.status(400).json({ error: 'AniList access token is required' });
      return;
    }

    try {
      const viewer = await anilist.getViewer(cleanToken);
      profiles.updatePrefs(session.userId, session.isAdmin, {
        anilistConnected: true,
        anilistUsername: viewer.name,
        anilistToken: cleanToken,
      });
      res.json({ ok: true, username: viewer.name });
    } catch (err) {
      res
        .status(400)
        .json({ error: err instanceof Error ? err.message : 'Invalid AniList token' });
    }
  });

  // Disconnect AniList & purge stored token
  router.post('/disconnect', requireAuth, (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    profiles.updatePrefs(session.userId, session.isAdmin, {
      anilistConnected: false,
      anilistUsername: undefined,
      anilistToken: undefined,
    });
    res.json({ ok: true });
  });

  // Auto or manual scrobble watched anime episode/movie to AniList
  router.post('/scrobble', requireAuth, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const prefs = profiles.getPrefs(session.userId, session.isAdmin);
    const { title, episodeNumber, isMovie, manual } = req.body as {
      title?: string;
      episodeNumber?: number;
      isMovie?: boolean;
      manual?: boolean;
    };
    if (!prefs.anilistConnected || !prefs.anilistToken || (!manual && !prefs.anilistAutoSync)) {
      res.json({ skipped: true });
      return;
    }
    if (!title) {
      res.status(400).json({ error: 'title required' });
      return;
    }

    try {
      const result = await anilist.scrobbleAnime(prefs.anilistToken, {
        title,
        episodeNumber: Number(episodeNumber || 1),
        isMovie: Boolean(isMovie),
      });
      res.json({ ok: true, result });
    } catch (err) {
      res
        .status(502)
        .json({ error: err instanceof Error ? err.message : 'AniList scrobble failed' });
    }
  });

  return router;
}
