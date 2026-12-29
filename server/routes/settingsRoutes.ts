import { Router } from 'express';
import type { RequestHandler, Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import type { AnimeMove } from '../services/animeMove.js';
import type { BazarrClient } from '../services/bazarrClient.js';
import type { ArrTitles } from '../services/downloads/arrTitles.js';
import { JellyfinError } from '../services/jellyfinClient.js';
import type { JellyfinClient } from '../services/jellyfinClient.js';
import type { LibraryManager } from '../services/libraryManager.js';
import { LIBRARY_USES } from '../services/mediaLibraries.js';
import type { LibraryUse, MediaLibrary } from '../services/mediaLibraries.js';
import { checkOpenSubtitlesLogin } from '../services/openSubtitlesLogin.js';
import type { ServiceField, ServiceSetup } from '../services/serviceSetup.js';
import type { ServerSettingsStore } from '../store/serverSettingsStore.js';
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
  jellyfin?: Pick<JellyfinClient, 'listBoxSets' | 'getLibraryItems'>;
  libraries: LibraryManager;
  titles?: Pick<ArrTitles, 'listFolders'>;
  /** Moves what is saved over before anime gets a card for each AniList entry. */
  prepareAnime?: AnimeMove['prepare'];
  requireAuth: RequestHandler;
  requireAdmin: RequestHandler;
}

const MAX_FIELD = 200;
const MAX_PATH = 1000;
const LIBRARY_TYPES: MediaLibrary['type'][] = ['movies', 'tv', 'mixed'];

function readText(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, MAX_FIELD) : '';
}

function readPath(value: unknown): string {
  return typeof value === 'string' && value.length <= MAX_PATH ? value : '';
}

function readPaths(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.map(readPath).filter(Boolean))] : [];
}

function sendNotSaved(res: Response, err: unknown): void {
  const status = err instanceof JellyfinError && err.status === 502 ? 502 : 400;
  res.status(status).json({ error: err instanceof Error ? err.message : 'Not saved' });
}

function registerSubtitleAccountRoutes(router: Router, deps: SettingsRoutesDeps): void {
  const { bazarr, getOpenSubtitlesApiKey, openSubtitlesApi, requireAdmin } = deps;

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
}

function registerServiceRoutes(router: Router, deps: SettingsRoutesDeps): void {
  const { services, requireAdmin } = deps;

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
}

function registerLibraryRoutes(router: Router, deps: SettingsRoutesDeps): void {
  const { libraries, requireAdmin } = deps;

  /** What an admin can choose from. */
  router.get('/choices', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const token = req.session!.jellyfinToken;
    const [found, isScanning] = await Promise.all([
      libraries.list(token).catch(() => null),
      libraries.isScanning(token).catch(() => false),
    ]);
    res.json({
      languages: LANGUAGES,
      libraries: found ?? [],
      isJellyfinAway: !found,
      isScanning,
    });
  });

  /** Folders that Jellyfin can see, for a library. */
  router.get('/libraries/folders', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      res.json(await libraries.browse(req.session!.jellyfinToken, readPath(req.query.path)));
    } catch (err) {
      sendNotSaved(res, err);
    }
  });

  router.post('/libraries', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const type = String(body.type) as MediaLibrary['type'];
    const use = String(body.use) as LibraryUse;
    if (!LIBRARY_TYPES.includes(type) || !LIBRARY_USES.includes(use)) {
      res.status(400).json({ error: 'Choose what it holds' });
      return;
    }
    try {
      const id = await libraries.create(req.session!.jellyfinToken, {
        name: readText(body.name),
        type,
        use,
        folders: readPaths(body.folders),
      });
      res.json({ id });
    } catch (err) {
      sendNotSaved(res, err);
    }
  });

  router.put('/libraries/:id', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const use = String(body.use) as LibraryUse;
    if (!LIBRARY_USES.includes(use)) {
      res.status(400).json({ error: 'Choose what it holds' });
      return;
    }
    try {
      await libraries.update(req.session!.jellyfinToken, String(req.params.id), {
        name: readText(body.name),
        use,
        folders: readPaths(body.folders),
      });
      res.json({ ok: true });
    } catch (err) {
      sendNotSaved(res, err);
    }
  });

  router.delete('/libraries/:id', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      await libraries.remove(req.session!.jellyfinToken, String(req.params.id));
      res.json({ ok: true });
    } catch (err) {
      sendNotSaved(res, err);
    }
  });
}

function registerCollectionAndGeneralRoutes(router: Router, deps: SettingsRoutesDeps): void {
  const { settings, jellyfin, titles, prepareAnime, requireAuth, requireAdmin } = deps;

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

  router.put('/general', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const patch = (req.body ?? {}) as Record<string, unknown>;
    try {
      await prepareAnime?.(req.session!, patch);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Could not move the anime over' });
      return;
    }
    try {
      res.json(settings.update(patch));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Not a valid setting' });
    }
  });
}

export function createSettingsRoutes(deps: SettingsRoutesDeps): Router {
  const router = Router();
  registerSubtitleAccountRoutes(router, deps);
  registerServiceRoutes(router, deps);
  registerLibraryRoutes(router, deps);
  registerCollectionAndGeneralRoutes(router, deps);
  return router;
}
