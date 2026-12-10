import { RequestHandler, Router } from 'express';
import { ArrClient } from '../services/arrClient.js';
import { CatalogMediaEntry, CatalogStore } from '../store/catalogStore.js';

interface DownloadsRoutesDeps {
  arr: ArrClient;
  catalog: CatalogStore;
  requireAdmin: RequestHandler;
  requireAdminOrMod: RequestHandler;
}

export function createDownloadsRoutes({
  arr,
  catalog,
  requireAdmin,
  requireAdminOrMod,
}: DownloadsRoutesDeps): Router {
  const router = Router();

  router.get('/queue', requireAdminOrMod, async (_req, res) => {
    try {
      const data = await arr.getQueue();
      res.json(data);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Queue load failed' });
    }
  });

  router.get('/releases', requireAdminOrMod, async (req, res) => {
    const tmdbId = Number(req.query.tmdbId || 0);
    const format = String(req.query.format || 'movie');
    const title = String(req.query.title || '');
    const seasonNumber = req.query.seasonNumber ? Number(req.query.seasonNumber) : undefined;

    if (!title && !tmdbId) {
      res.status(400).json({ error: 'title or tmdbId required' });
      return;
    }

    try {
      const releases = await arr.searchReleases({ tmdbId, format, title, seasonNumber });
      res.json({ releases });
    } catch (err) {
      res
        .status(502)
        .json({ error: err instanceof Error ? err.message : 'Release search failed' });
    }
  });

  router.post('/grab', requireAdmin, async (req, res) => {
    const { source, guid, indexerId, tmdbId, format } = req.body as {
      source?: 'sonarr' | 'radarr' | 'prowlarr';
      guid?: string;
      indexerId?: number;
      tmdbId?: number;
      format?: string;
    };

    try {
      await arr.grabRelease({
        source: source || 'prowlarr',
        guid: guid || '',
        indexerId: Number(indexerId || 0),
        tmdbId: Number(tmdbId || 0),
        format: format || 'movie',
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Grab failed' });
    }
  });

  router.post('/swap', requireAdmin, async (req, res) => {
    const { source, queueId, arrMediaId } = req.body as {
      source?: 'sonarr' | 'radarr';
      queueId?: number;
      arrMediaId?: number;
    };
    if (!source || !queueId) {
      res.status(400).json({ error: 'source and queueId required' });
      return;
    }
    try {
      await arr.swapTorrent({
        source,
        queueId: Number(queueId),
        arrMediaId: Number(arrMediaId || 0),
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Swap failed' });
    }
  });

  router.post('/cancel', requireAdmin, async (req, res) => {
    const { tmdbId, format, title, downloadId } = req.body as {
      tmdbId?: number;
      format?: string;
      title?: string;
      downloadId?: string;
    };
    try {
      await arr.cancelAndWipe({
        tmdbId: Number(tmdbId || 0),
        format: format || 'movie',
        title: title || '',
        downloadId,
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Cancel & Wipe failed' });
    }
  });

  router.post('/free', requireAdmin, async (req, res) => {
    const { tmdbId, format, title, seasonNumber, keepInCatalog } = req.body as {
      tmdbId?: number;
      format?: string;
      title?: string;
      seasonNumber?: number;
      keepInCatalog?: CatalogMediaEntry;
    };
    try {
      await arr.freeSpace({
        tmdbId: Number(tmdbId || 0),
        format: format || 'movie',
        title: title || '',
        seasonNumber,
      });
      if (keepInCatalog && keepInCatalog.id && keepInCatalog.title) {
        catalog.upsert(keepInCatalog);
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Free space failed' });
    }
  });

  router.post('/season', requireAdmin, async (req, res) => {
    const { tmdbId, title, seasonNumber } = req.body as {
      tmdbId?: number;
      title?: string;
      seasonNumber?: number;
    };
    if (!seasonNumber) {
      res.status(400).json({ error: 'seasonNumber required' });
      return;
    }
    try {
      await arr.downloadSeason({
        tmdbId: Number(tmdbId || 0),
        title: title || '',
        seasonNumber: Number(seasonNumber),
      });
      res.json({ ok: true });
    } catch (err) {
      res
        .status(502)
        .json({ error: err instanceof Error ? err.message : 'Season search failed' });
    }
  });

  router.post('/subtitles', requireAdmin, async (req, res) => {
    const { tmdbId, format } = req.body as { tmdbId?: number; format?: string };
    try {
      await arr.triggerBazarrSubtitles({
        tmdbId: Number(tmdbId || 0),
        format: format || 'movie',
      });
      res.json({ ok: true });
    } catch (err) {
      res
        .status(502)
        .json({ error: err instanceof Error ? err.message : 'Bazarr subtitle search failed' });
    }
  });

  return router;
}
