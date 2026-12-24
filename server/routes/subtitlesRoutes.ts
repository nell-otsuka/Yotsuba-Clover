import path from 'node:path';
import { RequestHandler, Router } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { ArrSource, isMovieFormat } from '../services/arrRequest.js';
import { BazarrClient, EpisodeNumber } from '../services/bazarrClient.js';
import { ArrTitles } from '../services/downloads/arrTitles.js';
import { JellyfinClient, JellyfinItemDto, JellyfinMediaStreamDto } from '../services/jellyfinClient.js';
import { subtitleFileKey, SubtitleGuard } from '../services/subtitles/subtitleGuard.js';
import { formatSubtitleLabel } from '../services/subtitles/trackLabel.js';
import { SubtitleFitStore } from '../store/subtitleFitStore.js';
import {
  normalizeSubtitleCodec,
  normalizeSubtitleLanguage,
  subtitleTrackKey,
  subtitleTrackSignature,
  SubtitleVisibilityStore,
} from '../store/subtitleVisibilityStore.js';

interface SubtitlesRoutesDeps {
  bazarr: BazarrClient;
  titles: ArrTitles;
  jellyfin: JellyfinClient;
  subtitleVisibility: SubtitleVisibilityStore;
  subtitleFits?: SubtitleFitStore;
  subtitleGuard?: SubtitleGuard;
  requireAdmin: RequestHandler;
  pollIntervalMs?: number;
  downloadWaitMs?: number;
  deleteWaitMs?: number;
}

const DEFAULT_POLL_INTERVAL_MS = 500;
const DEFAULT_DOWNLOAD_WAIT_MS = 12_000;
const DEFAULT_DELETE_WAIT_MS = 8_000;

function externalSubtitleKeys(item: JellyfinItemDto | null | undefined): Set<string> {
  const keys = new Set<string>();
  const streams = item?.MediaSources?.[0]?.MediaStreams || [];
  for (const s of streams) {
    if (s.Type === 'Subtitle' && s.IsExternal) {
      keys.add(subtitleTrackKey(s));
    }
  }
  return keys;
}

/** Names a search result. Bazarr gives no lasting id. */
function candidateKey(provider: string, releaseInfo: string): string {
  return `${provider}|${releaseInfo}`;
}

/** The text of every SRT file beside a video, so a download that does not fit can be undone. */
async function readSubtitleFiles(
  jellyfin: JellyfinClient,
  token: string,
  item: JellyfinItemDto
): Promise<Map<string, string>> {
  const texts = new Map<string, string>();
  const source = item.MediaSources?.[0];
  for (const s of source?.MediaStreams || []) {
    if (s.Type !== 'Subtitle' || !s.IsExternal || !/\.srt$/i.test(s.Path || '')) continue;
    const text = await jellyfin
      .getSubtitleText(token, item.Id, source!.Id || item.Id, s.Index, 'srt')
      .catch(() => '');
    if (text) texts.set(subtitleTrackKey(s), text);
  }
  return texts;
}

async function waitForSubtitleTrackChange(
  jellyfin: JellyfinClient,
  userId: string,
  token: string,
  itemId: string,
  matches: (externalKeys: Set<string>) => boolean,
  opts: { pollIntervalMs: number; maxWaitMs: number }
): Promise<boolean> {
  const startedAt = Date.now();
  const reRefreshAt = startedAt + Math.floor(opts.maxWaitMs / 2);
  let refreshedAgain = false;

  while (Date.now() - startedAt < opts.maxWaitMs) {
    try {
      const current = await jellyfin.getItem(userId, token, itemId);
      if (matches(externalSubtitleKeys(current))) return true;
    } catch {
      // Keep polling briefly while Jellyfin refreshes the item
    }
    if (!refreshedAgain && Date.now() >= reRefreshAt) {
      refreshedAgain = true;
      await jellyfin.refreshItem(token, itemId);
    }
    const remaining = opts.maxWaitMs - (Date.now() - startedAt);
    if (remaining <= 0) break;
    await new Promise((resolve) => setTimeout(resolve, Math.min(opts.pollIntervalMs, remaining)));
  }
  return false;
}

type MediaFormat = 'anime-series' | 'anime-movie' | 'movie' | 'tv';

const FORMATS: MediaFormat[] = ['anime-series', 'anime-movie', 'movie', 'tv'];

function parseFormat(raw: unknown): MediaFormat | null {
  return typeof raw === 'string' && FORMATS.includes(raw as MediaFormat)
    ? (raw as MediaFormat)
    : null;
}

function parseEpisode(seasonRaw: unknown, episodeRaw: unknown): EpisodeNumber | undefined {
  if (
    seasonRaw === undefined ||
    seasonRaw === null ||
    (typeof seasonRaw === 'string' && seasonRaw.trim() === '') ||
    episodeRaw === undefined ||
    episodeRaw === null ||
    (typeof episodeRaw === 'string' && episodeRaw.trim() === '')
  ) {
    return undefined;
  }
  const season = Number(seasonRaw);
  const episode = Number(episodeRaw);
  if (Number.isInteger(season) && season >= 0 && Number.isInteger(episode) && episode > 0) {
    return { season, episode };
  }
  return undefined;
}

function parseSeasonFilter(raw: unknown): { value: number | null; valid: boolean } {
  if (raw === undefined || raw === null || raw === '') {
    return { value: null, valid: true };
  }
  const n = Number(raw);
  if (Number.isInteger(n) && n >= 0) {
    return { value: n, valid: true };
  }
  return { value: null, valid: false };
}

function streamLabel(stream: JellyfinMediaStreamDto): string {
  return stream.DisplayTitle || stream.Title || (stream.Language || 'Unknown').toUpperCase();
}

function streamSignature(stream: JellyfinMediaStreamDto): string {
  return subtitleTrackSignature({
    label: streamLabel(stream),
    language: stream.Language || 'und',
    codec: stream.Codec || 'srt',
    isExternal: Boolean(stream.IsExternal),
    forced: Boolean(stream.IsForced),
    hi: Boolean(stream.IsHearingImpaired),
  });
}

function episodeSubtitleSignatures(
  ep: JellyfinItemDto
): { stream: JellyfinMediaStreamDto; signature: string }[] {
  const streams = ep.MediaSources?.[0]?.MediaStreams || [];
  const counts = new Map<string, number>();
  const out: { stream: JellyfinMediaStreamDto; signature: string }[] = [];
  for (const stream of streams) {
    if (stream.Type !== 'Subtitle') continue;
    const base = streamSignature(stream);
    const occurrence = (counts.get(base) || 0) + 1;
    counts.set(base, occurrence);
    const signature = occurrence === 1 ? base : `${base}#${occurrence}`;
    out.push({ stream, signature });
  }
  return out;
}

export interface GroupedSeriesSubtitleTrack {
  signature: string;
  label: string;
  language: string;
  codec: string;
  isExternal: boolean;
  forced: boolean;
  hi: boolean;
  episodeCount: number;
  hiddenCount: number;
  variantLabels: string[];
}

export function groupSeriesSubtitleTracks(
  episodes: JellyfinItemDto[],
  subtitleVisibility: SubtitleVisibilityStore
): GroupedSeriesSubtitleTrack[] {
  interface GroupBucket {
    signature: string;
    labelCounts: Map<string, number>;
    language: string;
    codec: string;
    isExternal: boolean;
    forced: boolean;
    hi: boolean;
    episodeIds: Set<string>;
    hiddenEpisodeIds: Set<string>;
  }

  const buckets = new Map<string, GroupBucket>();

  for (const ep of episodes) {
    for (const { stream: s, signature } of episodeSubtitleSignatures(ep)) {
      const label = streamLabel(s);
      const language = normalizeSubtitleLanguage(s.Language || 'und');
      const codec = normalizeSubtitleCodec(s.Codec || 'srt');
      const isExternal = Boolean(s.IsExternal);
      const forced = Boolean(s.IsForced);
      const hi = Boolean(s.IsHearingImpaired);

      let bucket = buckets.get(signature);
      if (!bucket) {
        bucket = {
          signature,
          labelCounts: new Map(),
          language,
          codec,
          isExternal,
          forced,
          hi,
          episodeIds: new Set(),
          hiddenEpisodeIds: new Set(),
        };
        buckets.set(signature, bucket);
      }

      bucket.labelCounts.set(label, (bucket.labelCounts.get(label) || 0) + 1);
      bucket.episodeIds.add(ep.Id);
      if (subtitleVisibility.isHidden(ep.Id, subtitleTrackKey(s))) {
        bucket.hiddenEpisodeIds.add(ep.Id);
      }
    }
  }

  return Array.from(buckets.values())
    .map((bucket) => {
      const sortedByFreq = Array.from(bucket.labelCounts.entries()).sort((a, b) => {
        if (b[1] !== a[1]) return b[1] - a[1];
        if (a[0].length !== b[0].length) return a[0].length - b[0].length;
        return a[0].localeCompare(b[0]);
      });
      const label = sortedByFreq[0]?.[0] || bucket.language.toUpperCase();
      const variantLabels =
        bucket.labelCounts.size > 1
          ? Array.from(bucket.labelCounts.keys()).sort((a, b) => a.localeCompare(b))
          : [];

      return {
        signature: bucket.signature,
        label,
        language: bucket.language,
        codec: bucket.codec,
        isExternal: bucket.isExternal,
        forced: bucket.forced,
        hi: bucket.hi,
        episodeCount: bucket.episodeIds.size,
        hiddenCount: bucket.hiddenEpisodeIds.size,
        variantLabels,
      };
    })
    .sort((a, b) => {
      if (b.episodeCount !== a.episodeCount) return b.episodeCount - a.episodeCount;
      if (a.language !== b.language) return a.language.localeCompare(b.language);
      if (a.label !== b.label) return a.label.localeCompare(b.label);
      if (Number(a.isExternal) !== Number(b.isExternal)) {
        return Number(a.isExternal) - Number(b.isExternal);
      }
      return a.signature.localeCompare(b.signature);
    });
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
  subtitleFits,
  subtitleGuard,
  requireAdmin,
  pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
  downloadWaitMs = DEFAULT_DOWNLOAD_WAIT_MS,
  deleteWaitMs = DEFAULT_DELETE_WAIT_MS,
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
        jellyfin.getItem(session.userId, session.jellyfinToken, jellyfinItemId),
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
          const fit = subtitleFits?.get(jellyfinItemId, trackKey);
          return {
            index: s.Index,
            trackKey,
            label: formatSubtitleLabel(s, fit).label,
            fit: fit?.status ?? null,
            language: (matched?.code2 || s.Language || 'und').toLowerCase(),
            codec: (s.Codec || 'srt').toLowerCase(),
            isExternal,
            hidden: subtitleVisibility.isHidden(jellyfinItemId, trackKey),
            forced: Boolean(matched?.forced ?? s.IsForced),
            hi: Boolean(matched?.hi ?? s.IsHearingImpaired),
            path: matched?.path || null,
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
      const itemId = String(req.query.jellyfinItemId || '');
      res.json({
        results: results
          .map((r) => ({
            ...r,
            wrong: subtitleFits?.isRejected(itemId, candidateKey(r.provider, r.releaseInfo)) ?? false,
          }))
          .sort((a, b) => Number(a.wrong) - Number(b.wrong)),
        providers,
      });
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
      releaseInfo?: string;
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
      const itemId = typeof body.jellyfinItemId === 'string' ? body.jellyfinItemId.trim() : '';
      const targetHi = Boolean(body.hi);
      const targetForced = Boolean(body.forced);
      const beforeItem = itemId
        ? await jellyfin.getItem(session.userId, session.jellyfinToken, itemId).catch(() => null)
        : null;
      const beforeKeys = beforeItem ? externalSubtitleKeys(beforeItem) : null;
      const hasMatchingSlot = Boolean(
        beforeItem?.MediaSources?.[0]?.MediaStreams?.some(
          (s) =>
            s.Type === 'Subtitle' &&
            Boolean(s.IsExternal) &&
            Boolean(s.IsForced) === targetForced &&
            Boolean(s.IsHearingImpaired) === targetHi
        )
      );
      const beforeTexts =
        beforeItem && subtitleGuard
        ? await readSubtitleFiles(jellyfin, session.jellyfinToken, beforeItem)
        : new Map<string, string>();
      await bazarr.downloadManualSubtitle(arrTarget.source, arrTarget.arrId, episode, {
        provider: body.provider.trim(),
        subtitle: body.subtitle.trim(),
        hi: targetHi,
        forced: targetForced,
      });
      if (itemId) {
        await jellyfin.refreshItem(session.jellyfinToken, itemId);
        if (beforeKeys !== null) {
          await waitForSubtitleTrackChange(
            jellyfin,
            session.userId,
            session.jellyfinToken,
            itemId,
            (keys) =>
              keys.size > beforeKeys.size || Array.from(keys).some((key) => !beforeKeys.has(key)),
            {
              pollIntervalMs,
              maxWaitMs: hasMatchingSlot ? Math.min(downloadWaitMs, 2_500) : downloadWaitMs,
            }
          );
        }
      }
      const file =
        itemId && subtitleGuard
          ? await bazarr.findNewestDownload(arrTarget.source, arrTarget.arrId, episode)
          : undefined;
      if (file && subtitleGuard) {
        const fit = await subtitleGuard.checkFile(itemId, file);
        if (fit === 'wrong') {
          subtitleFits?.reject(
            itemId,
            candidateKey(body.provider.trim(), String(body.releaseInfo || ''))
          );
          const before = beforeTexts.get(subtitleFileKey(file));
          if (before) await bazarr.restoreSubtitleFile(file, before);
          else await bazarr.deleteSubtitleFile(file);
          await jellyfin.refreshItem(session.jellyfinToken, itemId);
          res.status(422).json({
            error: before
              ? 'This subtitle is for another version or film. Your previous one was kept.'
              : 'This subtitle is for another version or film, so it was removed.',
          });
          return;
        }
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
      const deletedPath = body.path.trim();
      await bazarr.deleteExternalSubtitle(arrTarget.source, arrTarget.arrId, episode, {
        language: body.language.trim(),
        forced: Boolean(body.forced),
        hi: Boolean(body.hi),
        path: deletedPath,
      });
      const itemId = typeof body.jellyfinItemId === 'string' ? body.jellyfinItemId.trim() : '';
      if (itemId) {
        const fileBase = path.basename(deletedPath.replace(/\\/g, '/')).toLowerCase();
        if (fileBase) {
          subtitleVisibility.setHidden(itemId, `ext:${fileBase}`, false);
        }
        await jellyfin.refreshItem(session.jellyfinToken, itemId);
        if (fileBase) {
          const targetKey = `ext:${fileBase}`;
          await waitForSubtitleTrackChange(
            jellyfin,
            session.userId,
            session.jellyfinToken,
            itemId,
            (keys) => !keys.has(targetKey),
            { pollIntervalMs, maxWaitMs: deleteWaitMs }
          );
        }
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

  // Admin: group subtitle tracks across a season or all episodes of a series by structural signature
  router.get('/series-state', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const seriesJellyfinId =
      typeof req.query.seriesJellyfinId === 'string' ? req.query.seriesJellyfinId.trim() : '';
    const parsedSeason = parseSeasonFilter(req.query.season);
    if (!seriesJellyfinId) {
      res.status(400).json({ error: 'seriesJellyfinId is required' });
      return;
    }
    if (!parsedSeason.valid) {
      res.status(400).json({ error: 'season must be a non-negative integer' });
      return;
    }

    try {
      const episodes = await jellyfin.getSeriesEpisodes(
        session.userId,
        session.jellyfinToken,
        seriesJellyfinId
      );
      const scoped =
        parsedSeason.value === null
          ? episodes
          : episodes.filter((ep) => (ep.ParentIndexNumber ?? 1) === parsedSeason.value);
      const tracks = groupSeriesSubtitleTracks(scoped, subtitleVisibility);
      res.json({ totalEpisodes: scoped.length, tracks });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load series subtitle state';
      res.status(502).json({ error: message });
    }
  });

  // Admin: batch enable/disable a matching subtitle track across a season or all episodes of a series
  router.patch('/visibility/batch', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const { seriesJellyfinId, season, signature, match, hidden } = (req.body || {}) as {
      seriesJellyfinId?: string;
      season?: number;
      signature?: string;
      match?: {
        label?: string;
        language?: string;
        codec?: string;
        isExternal?: boolean;
        forced?: boolean;
        hi?: boolean;
      };
      hidden?: boolean;
    };
    const hasSignature = typeof signature === 'string' && signature.trim().length > 0;
    const hasMatch =
      Boolean(match) &&
      typeof match!.label === 'string' &&
      typeof match!.language === 'string' &&
      typeof match!.codec === 'string' &&
      typeof match!.isExternal === 'boolean';
    const parsedSeason = parseSeasonFilter(season);

    if (!seriesJellyfinId?.trim() || (!hasSignature && !hasMatch) || typeof hidden !== 'boolean') {
      res.status(400).json({
        error: 'seriesJellyfinId, signature or match track details, and hidden boolean are required',
      });
      return;
    }
    if (!parsedSeason.valid) {
      res.status(400).json({ error: 'season must be a non-negative integer' });
      return;
    }

    try {
      const episodes = await jellyfin.getSeriesEpisodes(
        session.userId,
        session.jellyfinToken,
        seriesJellyfinId.trim()
      );
      const scoped =
        parsedSeason.value === null
          ? episodes
          : episodes.filter((ep) => (ep.ParentIndexNumber ?? 1) === parsedSeason.value);

      const targetSig = hasSignature
        ? signature!.trim()
        : subtitleTrackSignature({
            label: match!.label!,
            language: match!.language!,
            codec: match!.codec!,
            isExternal: match!.isExternal!,
            forced: Boolean(match!.forced),
            hi: Boolean(match!.hi),
          });

      const updates: { itemId: string; trackKey: string }[] = [];
      let matchedEpisodes = 0;

      for (const ep of scoped) {
        let epMatched = false;
        for (const { stream: s, signature: sig } of episodeSubtitleSignatures(ep)) {
          if (sig === targetSig) {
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
