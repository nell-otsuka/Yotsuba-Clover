import path from 'node:path';
import { RequestHandler, Router } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { ArrSource, isMovieFormat } from '../services/arrRequest.js';
import { BazarrClient, EpisodeNumber } from '../services/bazarrClient.js';
import { ArrTitles } from '../services/downloads/arrTitles.js';
import { JellyfinClient } from '../services/jellyfinClient.js';
import {
  subtitleTrackKey,
  subtitleTrackSignature,
  SubtitleVisibilityStore,
} from '../store/subtitleVisibilityStore.js';

interface SubtitlesRoutesDeps {
  bazarr: BazarrClient;
  titles: ArrTitles;
  jellyfin: JellyfinClient;
  subtitleVisibility: SubtitleVisibilityStore;
  requireAdmin: RequestHandler;
}

type MediaFormat = 'anime-series' | 'anime-movie' | 'movie' | 'tv';

const FORMATS: MediaFormat[] = ['anime-series', 'anime-movie', 'movie', 'tv'];

function parseFormat(raw: unknown): MediaFormat | null {
  return typeof raw === 'string' && FORMATS.includes(raw as MediaFormat)
    ? (raw as MediaFormat)
    : null;
}

function parseEpisode(seasonRaw: unknown, episodeRaw: unknown): EpisodeNumber | undefined {
  const season = Number(seasonRaw);
  const episode = Number(episodeRaw);
  if (Number.isInteger(season) && season > 0 && Number.isInteger(episode) && episode > 0) {
    return { season, episode };
  }
  return undefined;
}

async function resolveArrTarget(
  titles: ArrTitles,
  tmdbId: number,
  format: MediaFormat
): Promise<{ source: ArrSource; arrId: number } | null> {
  const source: ArrSource = isMovieFormat(format) ? 'radarr' : 'sonarr';
  const found = await titles.findExisting(source, tmdbId);
  if (!found) return null;
  return { source, arrId: found.id };
}

export function createSubtitlesRoutes({
  bazarr,
  titles,
  jellyfin,
  subtitleVisibility,
  requireAdmin,
}: SubtitlesRoutesDeps): Router {
  const router = Router();

  // Admin: load Bazarr provider health + current embedded & downloaded subtitles for a movie/episode
  router.get('/state', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const tmdbId = Number(req.query.tmdbId);
    const format = parseFormat(req.query.format);
    const jellyfinItemId = typeof req.query.jellyfinItemId === 'string' ? req.query.jellyfinItemId.trim() : '';
    const episode = parseEpisode(req.query.season, req.query.episode);
    if (!Number.isFinite(tmdbId) || tmdbId <= 0 || !format || !jellyfinItemId) {
      res.status(400).json({ error: 'Valid tmdbId, format, and jellyfinItemId are required' });
      return;
    }

    try {
      const [providers, jfItem, arrTarget] = await Promise.all([
        bazarr.getProviders().catch(() => []),
        jellyfin.getItem(session.userId, session.jellyfinToken, jellyfinItemId).catch(() => null),
        resolveArrTarget(titles, tmdbId, format).catch(() => null),
      ]);

      const bazarrSubs = arrTarget
        ? (await bazarr.getVideoSubtitles(arrTarget.source, arrTarget.arrId, episode).catch(() => ({ subtitles: [] }))).subtitles
        : [];
      const bazarrByFile = new Map(
        bazarrSubs
          .filter((s) => Boolean(s.path))
          .map((s) => [path.basename(s.path!.replace(/\\/g, '/')).toLowerCase(), s])
      );

      const streams = jfItem?.MediaSources?.[0]?.MediaStreams || [];
      const tracks = streams
        .filter((s) => s.Type === 'Subtitle')
        .map((s) => {
          const trackKey = subtitleTrackKey(s);
          const isExternal = Boolean(s.IsExternal);
          const fileBase = s.Path ? path.basename(s.Path.replace(/\\/g, '/')).toLowerCase() : '';
          const matched = isExternal && fileBase ? bazarrByFile.get(fileBase) : undefined;
          return {
            index: s.Index,
            trackKey,
            label: s.DisplayTitle || s.Title || (s.Language || 'Unknown').toUpperCase(),
            language: (matched?.code2 || s.Language || 'und').toLowerCase(),
            codec: (s.Codec || 'srt').toLowerCase(),
            isExternal,
            hidden: subtitleVisibility.isHidden(jellyfinItemId, trackKey),
            forced: Boolean(matched?.forced ?? s.IsForced),
            hi: Boolean(matched?.hi),
            path: matched?.path || (isExternal ? s.Path || null : null),
          };
        });

      res.json({ providers, tracks });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load subtitle status';
      res.status(502).json({ error: message });
    }
  });

  // Admin: live manual search across Bazarr providers
  router.get('/search', requireAdmin, async (req, res) => {
    const tmdbId = Number(req.query.tmdbId);
    const format = parseFormat(req.query.format);
    const episode = parseEpisode(req.query.season, req.query.episode);
    if (!Number.isFinite(tmdbId) || tmdbId <= 0 || !format) {
      res.status(400).json({ error: 'Valid tmdbId and format are required' });
      return;
    }

    try {
      const arrTarget = await resolveArrTarget(titles, tmdbId, format);
      if (!arrTarget) {
        res.status(404).json({ error: 'This title is not indexed in Sonarr or Radarr yet' });
        return;
      }
      const [results, providers] = await Promise.all([
        bazarr.searchManualSubtitles(arrTarget.source, arrTarget.arrId, episode),
        bazarr.getProviders().catch(() => []),
      ]);
      res.json({ results, providers });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Subtitle search failed';
      res.status(502).json({ error: message });
    }
  });

  // Admin: download a chosen subtitle candidate and refresh Jellyfin item tracks
  router.post('/download', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const body = (req.body || {}) as {
      tmdbId?: number;
      format?: MediaFormat;
      jellyfinItemId?: string;
      season?: number;
      episode?: number;
      provider?: string;
      subtitle?: string;
      hi?: boolean;
      forced?: boolean;
    };
    const tmdbId = Number(body.tmdbId);
    const format = parseFormat(body.format);
    const episode = parseEpisode(body.season, body.episode);
    if (
      !Number.isFinite(tmdbId) ||
      tmdbId <= 0 ||
      !format ||
      !body.provider?.trim() ||
      !body.subtitle?.trim()
    ) {
      res.status(400).json({ error: 'Missing required subtitle download fields' });
      return;
    }

    try {
      const arrTarget = await resolveArrTarget(titles, tmdbId, format);
      if (!arrTarget) {
        res.status(404).json({ error: 'This title is not indexed in Sonarr or Radarr yet' });
        return;
      }
      await bazarr.downloadManualSubtitle(arrTarget.source, arrTarget.arrId, episode, {
        provider: body.provider.trim(),
        subtitle: body.subtitle.trim(),
        hi: Boolean(body.hi),
        forced: Boolean(body.forced),
      });
      if (body.jellyfinItemId) {
        await jellyfin.refreshItem(session.jellyfinToken, body.jellyfinItemId);
      }
      res.json({ ok: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Subtitle download failed';
      res.status(502).json({ error: message });
    }
  });

  // Admin: delete a downloaded external subtitle file from disk via Bazarr
  router.delete('/', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const body = (req.body || {}) as {
      tmdbId?: number;
      format?: MediaFormat;
      jellyfinItemId?: string;
      season?: number;
      episode?: number;
      language?: string;
      forced?: boolean;
      hi?: boolean;
      path?: string;
    };
    const tmdbId = Number(body.tmdbId);
    const format = parseFormat(body.format);
    const episode = parseEpisode(body.season, body.episode);
    if (
      !Number.isFinite(tmdbId) ||
      tmdbId <= 0 ||
      !format ||
      !body.path?.trim() ||
      !body.language?.trim()
    ) {
      res.status(400).json({ error: 'Missing required subtitle delete fields' });
      return;
    }

    try {
      const arrTarget = await resolveArrTarget(titles, tmdbId, format);
      if (!arrTarget) {
        res.status(404).json({ error: 'This title is not indexed in Sonarr or Radarr yet' });
        return;
      }
      await bazarr.deleteExternalSubtitle(arrTarget.source, arrTarget.arrId, episode, {
        language: body.language.trim(),
        forced: Boolean(body.forced),
        hi: Boolean(body.hi),
        path: body.path.trim(),
      });
      if (body.jellyfinItemId) {
        await jellyfin.refreshItem(session.jellyfinToken, body.jellyfinItemId);
      }
      res.json({ ok: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not delete subtitle';
      res.status(502).json({ error: message });
    }
  });

  // Admin: enable or disable (show/hide in player menu) any embedded or downloaded subtitle track
  router.patch('/visibility', requireAdmin, (req, res) => {
    const { jellyfinItemId, trackKey, hidden } = (req.body || {}) as {
      jellyfinItemId?: string;
      trackKey?: string;
      hidden?: boolean;
    };
    if (!jellyfinItemId?.trim() || !trackKey?.trim() || typeof hidden !== 'boolean') {
      res.status(400).json({ error: 'jellyfinItemId, trackKey, and hidden boolean are required' });
      return;
    }
    const hiddenKeys = subtitleVisibility.setHidden(
      jellyfinItemId.trim(),
      trackKey.trim(),
      hidden
    );
    res.json({ hiddenKeys });
  });

  // Admin: batch enable/disable a matching subtitle track across a season or all episodes of a series
  router.patch('/visibility/batch', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const { seriesJellyfinId, season, match, hidden } = (req.body || {}) as {
      seriesJellyfinId?: string;
      season?: number;
      match?: { label?: string; language?: string; codec?: string; isExternal?: boolean };
      hidden?: boolean;
    };
    if (
      !seriesJellyfinId?.trim() ||
      !match ||
      typeof match.label !== 'string' ||
      typeof match.language !== 'string' ||
      typeof match.codec !== 'string' ||
      typeof match.isExternal !== 'boolean' ||
      typeof hidden !== 'boolean'
    ) {
      res.status(400).json({ error: 'seriesJellyfinId, match track details, and hidden boolean are required' });
      return;
    }

    const seasonNum =
      season !== undefined && Number.isInteger(Number(season)) && Number(season) > 0
        ? Number(season)
        : null;

    try {
      const episodes = await jellyfin.getSeriesEpisodes(
        session.userId,
        session.jellyfinToken,
        seriesJellyfinId.trim()
      );
      const scoped =
        seasonNum === null
          ? episodes
          : episodes.filter((ep) => (ep.ParentIndexNumber || 1) === seasonNum);

      const targetSig = subtitleTrackSignature({
        label: match.label,
        language: match.language,
        codec: match.codec,
        isExternal: match.isExternal,
      });

      const updates: { itemId: string; trackKey: string }[] = [];
      let matchedEpisodes = 0;

      for (const ep of scoped) {
        const streams = ep.MediaSources?.[0]?.MediaStreams || [];
        let epMatched = false;
        for (const s of streams) {
          if (s.Type !== 'Subtitle') continue;
          const label = s.DisplayTitle || s.Title || (s.Language || 'Unknown').toUpperCase();
          const language = (s.Language || 'und').toLowerCase();
          const codec = (s.Codec || 'srt').toLowerCase();
          const isExternal = Boolean(s.IsExternal);
          if (subtitleTrackSignature({ label, language, codec, isExternal }) === targetSig) {
            updates.push({ itemId: ep.Id, trackKey: subtitleTrackKey(s) });
            epMatched = true;
          }
        }
        if (epMatched) matchedEpisodes += 1;
      }

      subtitleVisibility.setHiddenBatch(updates, hidden);
      res.json({ matchedEpisodes, totalEpisodes: scoped.length });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to apply subtitle visibility across episodes';
      res.status(502).json({ error: message });
    }
  });

  return router;
}
