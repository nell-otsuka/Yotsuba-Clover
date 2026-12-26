import { RequestHandler, Response, Router } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { BazarrClient } from '../services/bazarrClient.js';
import { JellyfinClient } from '../services/jellyfinClient.js';
import { ArrTitles } from '../services/downloads/arrTitles.js';
import { readLibraries } from '../services/mediaLibraries.js';
import { checkOpenSubtitlesLogin } from '../services/openSubtitlesLogin.js';
import { ServiceField, ServiceSetup } from '../services/serviceSetup.js';
import { ServerSettingsStore } from '../store/serverSettingsStore.js';
import { LANGUAGES } from '../utils/languages.js';

type SubtitleAccounts = Pick<
  BazarrClient,
  'getOpenSubtitles' | 'saveOpenSubtitles' | 'removeOpenSubtitles'
>;

interface SettingsRoutesDeps {
  settings: ServerSettingsStore;
  services: ServiceSetup;
  bazarr: SubtitleAccounts;
  /** This server's OpenSubtitles.com app key, used to check an account before saving it. */
  getOpenSubtitlesApiKey: () => string;
  /** Where the login check goes; only tests change it. */
  openSubtitlesApi?: string;
  jellyfin?: Pick<JellyfinClient, 'getUserViews' | 'listBoxSets' | 'getLibraryItems'>;
  titles?: Pick<ArrTitles, 'listFolders'>;
  requireAuth: RequestHandler;
  requireAdmin: RequestHandler;
}

const MAX_FIELD = 200;

function readText(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, MAX_FIELD) : '';
}

export function createSettingsRoutes({
  settings,
  services,
  bazarr,
  getOpenSubtitlesApiKey,
  openSubtitlesApi,
  jellyfin,
  titles,
  requireAuth,
  requireAdmin,
}: SettingsRoutesDeps): Router {
  const router = Router();

  const sendOpenSubtitles = async (res: Response) => {
    const { username, loginFailed } = await bazarr.getOpenSubtitles();
    res.json({
      username,
      status: !username ? 'off' : loginFailed ? 'wrong' : 'on',
      checksLogin: Boolean(getOpenSubtitlesApiKey()),
    });
  };

  const failed = (res: Response, err: unknown) => {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Bazarr does not answer' });
  };

  router.get('/subtitles', requireAdmin, async (_req, res) => {
    try {
      await sendOpenSubtitles(res);
    } catch (err) {
      failed(res, err);
    }
  });

  router.put('/subtitles', requireAdmin, async (req, res) => {
    const body = (req.body ?? {}) as { username?: unknown; password?: unknown };
    const username = readText(body.username);
    const password = typeof body.password === 'string' ? body.password.slice(0, MAX_FIELD) : '';
    if (!username || !password) {
      res.status(400).json({ error: 'Enter the username and password' });
      return;
    }
    try {
      const appKey = getOpenSubtitlesApiKey();
      if (appKey) {
        const login = await checkOpenSubtitlesLogin(appKey, username, password, openSubtitlesApi);
        if (login === 'wrong') {
          res.status(400).json({ error: 'Wrong username or password' });
          return;
        }
      }
      await bazarr.saveOpenSubtitles(username, password);
      await sendOpenSubtitles(res);
    } catch (err) {
      failed(res, err);
    }
  });

  router.delete('/subtitles', requireAdmin, async (_req, res) => {
    try {
      await bazarr.removeOpenSubtitles();
      await sendOpenSubtitles(res);
    } catch (err) {
      failed(res, err);
    }
  });

  router.get('/services', requireAdmin, async (_req, res) => {
    res.json(await services.list());
  });

  /** Services nearby that are not in use yet. */
  router.get('/services/found', requireAdmin, async (_req, res) => {
    res.json(await services.find());
  });

  router.put('/services/:id', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id);
    if (!services.isService(id)) {
      res.status(404).json({ error: 'Unknown service' });
      return;
    }
    try {
      const typed = (req.body ?? {}) as Partial<Record<ServiceField, unknown>>;
      await services.save(id, typed, req.session!);
      res.json(await services.list());
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Not saved' });
    }
  });

  router.delete('/services/:id', requireAdmin, async (req, res) => {
    const id = String(req.params.id);
    if (!services.isService(id) || id === 'jellyfin') {
      res.status(400).json({ error: 'This service cannot be removed' });
      return;
    }
    services.remove(id);
    res.json(await services.list());
  });

  /** What an admin can choose from. */
  router.get('/choices', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const { userId, jellyfinToken } = req.session!;
    const views = (await jellyfin?.getUserViews(userId, jellyfinToken).catch(() => [])) ?? [];
    res.json({
      languages: LANGUAGES,
      libraries: readLibraries(views, settings.get().libraries),
    });
  });

  /** What a collection can be filled from and where its downloads can go. */
  router.get('/collections', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const { userId, jellyfinToken } = req.session!;
    const [boxSets, movieFolders, seriesFolders] = await Promise.all([
      jellyfin?.listBoxSets(userId, jellyfinToken).catch(() => []),
      titles?.listFolders('radarr').catch(() => []),
      titles?.listFolders('sonarr').catch(() => []),
    ]);
    res.json({
      boxSets: boxSets ?? [],
      movieFolders: movieFolders ?? [],
      seriesFolders: seriesFolders ?? [],
    });
  });

  /** The titles of a collection made in Jellyfin, written like in `Collection.added`. */
  router.get('/collections/:id', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const { userId, jellyfinToken } = req.session!;
    try {
      const items =
        (await jellyfin?.getLibraryItems(userId, jellyfinToken, String(req.params.id))) ?? [];
      res.json({
        titles: items.map(({ Id, Type, ProviderIds }) => {
          const tmdbId = Number(ProviderIds?.Tmdb || 0);
          return tmdbId > 0 ? `${Type === 'Movie' ? 'movie' : 'tv'}:${tmdbId}` : `jf-${Id}`;
        }),
      });
    } catch {
      res.status(502).json({ error: 'Jellyfin does not answer' });
    }
  });

  router.get('/general', requireAuth, (req: AuthenticatedRequest, res) => {
    const general = settings.get();
    // It also says which accounts see a collection
    res.json(req.session?.isAdmin ? general : { ...general, collections: null });
  });

  router.put('/general', requireAdmin, (req, res) => {
    try {
      res.json(settings.update((req.body ?? {}) as Record<string, unknown>));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Not a valid setting' });
    }
  });

  return router;
}
