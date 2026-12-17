import fs from 'node:fs';
import { RequestHandler, Router } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.js';
import {
  JellyfinClient,
  JellyfinItemDto,
  JellyfinViewDto,
} from '../services/jellyfinClient.js';
import { resolveReleaseStatus, SeerrClient } from '../services/seerrClient.js';
import {
  latestEpisodeBySeries,
  progressPercent,
  seriesWatchState,
  watchStateOf,
} from '../services/watchState.js';
import { mergeCast } from '../services/castList.js';
import { episodeBytes, sumSeriesBytes, toGB } from '../services/seriesSize.js';
import {
  ArtworkMediaType,
  ArtworkSlot,
  ArtworkStore,
  normalizeArtworkContentType,
} from '../store/artworkStore.js';
import { AddedDateStore } from '../store/addedDateStore.js';
import { CatalogMediaEntry, CatalogStore } from '../store/catalogStore.js';
import { CastMemberDto, CategoryTab } from '../types.js';

interface LibraryRoutesDeps {
  jellyfin: JellyfinClient;
  catalog: CatalogStore;
  artwork?: ArtworkStore;
  addedDates?: AddedDateStore;
  seerr: SeerrClient;
  requireAuth: RequestHandler;
  requireAdmin: RequestHandler;
}

const MAX_REMOTE_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_UPLOAD_IMAGE_BYTES = 6 * 1024 * 1024;
const PROVIDER_TAG_RE = /\s*\[(?:tmdb|imdb|tvdb)id-[^\]]+\]\s*/gi;

/**
 * Strips Radarr/Sonarr folder provider tags (e.g. "Title (2024) [tmdbid-12345]")
 * that Jellyfin briefly exposes as item.Name before TMDB metadata finishes scanning.
 */
export function cleanJellyfinTitle(name: string): string {
  if (!PROVIDER_TAG_RE.test(name)) return name;
  PROVIDER_TAG_RE.lastIndex = 0;
  const withoutTag = name.replace(PROVIDER_TAG_RE, ' ').trim();
  const withoutFolderYear = withoutTag.replace(/\s*\(\d{4}\)$/, '').trim();
  return withoutFolderYear || withoutTag || name;
}

async function fetchImageBuffer(url: string): Promise<{ buffer: Buffer; contentType: string }> {
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Could not download image (${res.status})`);
  const contentType = normalizeArtworkContentType(res.headers.get('content-type') || '');
  if (!contentType) throw new Error('Remote artwork is not a PNG, JPEG, or WebP image');
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length === 0) throw new Error('Remote artwork file is empty');
  if (buffer.length > MAX_REMOTE_IMAGE_BYTES) {
    throw new Error('Remote artwork exceeds maximum allowed size');
  }
  return { buffer, contentType };
}

function parseDataUrlImage(dataUrl: string): { buffer: Buffer; contentType: string } | null {
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,(.+)$/);
  if (!match) return null;
  const contentType = normalizeArtworkContentType(match[1]);
  if (!contentType) return null;
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0 || buffer.length > MAX_UPLOAD_IMAGE_BYTES) return null;
  return { buffer, contentType };
}

const TICKS_PER_MINUTE = 600_000_000;

function classifyView(view: JellyfinViewDto): {
  category: CategoryTab;
  defaultFormat: 'anime-series' | 'anime-movie' | 'movie' | 'tv';
} | null {
  const n = view.Name.toLowerCase();
  if (n.includes('anime') && (n.includes('movie') || n.includes('film'))) {
    return { category: 'anime', defaultFormat: 'anime-movie' };
  }
  if (n.includes('anime')) {
    return { category: 'anime', defaultFormat: 'anime-series' };
  }
  if (n.includes('movie') || n.includes('film') || view.CollectionType === 'movies') {
    return { category: 'movies', defaultFormat: 'movie' };
  }
  if (n.includes('tv') || n.includes('show') || n.includes('series') || view.CollectionType === 'tvshows') {
    return { category: 'tv', defaultFormat: 'tv' };
  }
  return null;
}

function mapJellyfinItem(
  item: JellyfinItemDto,
  category: CategoryTab,
  defaultFormat: 'anime-series' | 'anime-movie' | 'movie' | 'tv',
  resumeBySeriesId: Map<string, JellyfinItemDto>
) {
  const format =
    category === 'anime'
      ? item.Type === 'Movie'
        ? 'anime-movie'
        : 'anime-series'
      : item.Type === 'Movie'
      ? 'movie'
      : defaultFormat;

  const tmdbId = Number(item.ProviderIds?.Tmdb || 0);
  const runtimeMin = item.RunTimeTicks
    ? Math.max(1, Math.round(item.RunTimeTicks / TICKS_PER_MINUTE))
    : 0;

  const primarySource = item.MediaSources?.[0];
  const sizeGB = primarySource?.Size
    ? Number((primarySource.Size / 1024 ** 3).toFixed(1))
    : undefined;

  const watchState =
    item.Type === 'Series'
      ? watchStateOf(resumeBySeriesId.get(item.Id), true)
      : watchStateOf(item);

  const primaryTag = item.ImageTags?.Primary;
  const backdropTag = item.BackdropImageTags?.[0];
  const poster = primaryTag
    ? `/api/library/image/${encodeURIComponent(item.Id)}/Primary?w=500&tag=${encodeURIComponent(primaryTag)}`
    : '';
  const backdrop = backdropTag
    ? `/api/library/image/${encodeURIComponent(item.Id)}/Backdrop?w=1280&tag=${encodeURIComponent(backdropTag)}`
    : poster;

  const cast: CastMemberDto[] = mergeCast(
    (item.People || [])
      .filter((p) => p.Type === 'Actor' || !p.Type)
      .map((p) => ({
        personId: p.Id,
        name: p.Name,
        character: p.Role || '',
        profile:
          p.Id && p.PrimaryImageTag
            ? `/api/library/image/${encodeURIComponent(p.Id)}/Primary?w=200`
            : null,
      }))
  );

  const releaseDate = item.PremiereDate?.slice(0, 10) || '';
  const mediaType = item.Type === 'Movie' ? 'movie' : 'tv';

  const studios = Array.from(
    new Set((item.Studios || []).map((s) => s.Name?.trim() || '').filter(Boolean))
  );

  return {
    id: `jf-${item.Id}`,
    jellyfinId: item.Id,
    tmdbId,
    category,
    format,
    title: cleanJellyfinTitle(item.Name),
    originalTitle: item.OriginalTitle,
    year: String(item.ProductionYear || releaseDate.slice(0, 4) || ''),
    releaseDate,
    addedAt: item.DateCreated || '',
    rating: Number((item.CommunityRating || 0).toFixed(1)),
    poster,
    backdrop,
    overview: item.Overview || 'No synopsis available yet.',
    genres: item.Genres && item.Genres.length > 0 ? item.Genres : ['General'],
    runtimeMin,
    episodesCount: item.Type === 'Series' ? item.RecursiveItemCount || undefined : undefined,
    seasonsCount: item.Type === 'Series' ? item.ChildCount || 1 : undefined,
    releaseStatus: resolveReleaseStatus(item.Status, releaseDate, mediaType),
    studio: studios[0] || 'Unknown Studio',
    studios: studios.length > 0 ? studios : undefined,
    libraryStatus: 'ready' as const,
    inWatchlist: true,
    sizeGB,
    ...watchState,
    cast,
  };
}

function mapCatalogEntry(entry: CatalogMediaEntry, artwork?: ArtworkStore) {
  const mediaType: ArtworkMediaType =
    entry.format === 'movie' || entry.format === 'anime-movie' ? 'movie' : 'tv';
  const custom = artwork && entry.tmdbId > 0 ? artwork.getUrls(mediaType, entry.tmdbId) : null;
  return {
    ...entry,
    poster: custom?.poster || entry.poster,
    backdrop: custom?.backdrop || entry.backdrop || custom?.poster || entry.poster,
    ...(custom && custom.artworkBytes > 0 ? { artworkBytes: custom.artworkBytes } : {}),
    libraryStatus: 'saved' as const,
    inWatchlist: true,
    cast: [],
  };
}

export function createLibraryRoutes({
  jellyfin,
  catalog,
  artwork,
  addedDates,
  seerr,
  requireAuth,
  requireAdmin,
}: LibraryRoutesDeps): Router {
  const router = Router();
  const syncedToJellyfin = new Set<string>();

  const syncCustomArtworkToJellyfin = (
    token: string,
    jellyfinId: string,
    mediaType: ArtworkMediaType,
    tmdbId: number
  ) => {
    if (!artwork || !jellyfinId || tmdbId <= 0) return;
    for (const slot of ['Primary', 'Backdrop'] as ArtworkSlot[]) {
      const file = artwork.readFile(mediaType, tmdbId, slot);
      if (!file) continue;
      const syncKey = `${jellyfinId}:${slot}:${file.updatedAt}`;
      if (syncedToJellyfin.has(syncKey)) continue;
      syncedToJellyfin.add(syncKey);
      void fs.promises
        .readFile(file.filePath)
        .then((buf) =>
          jellyfin.uploadItemImage(token, jellyfinId, slot, buf.toString('base64'), file.contentType)
        )
        .catch(() => {
          syncedToJellyfin.delete(syncKey);
        });
    }
  };

  // Serve persistent custom artwork stored in Yotsuba
  router.get('/custom-artwork/:mediaType/:tmdbId/:imageType', (req, res) => {
    if (!artwork) {
      res.status(404).end();
      return;
    }
    const mediaType: ArtworkMediaType | null =
      req.params.mediaType === 'movie'
        ? 'movie'
        : req.params.mediaType === 'tv'
          ? 'tv'
          : null;
    const tmdbId = Number(req.params.tmdbId);
    const slot: ArtworkSlot | null =
      req.params.imageType === 'Backdrop'
        ? 'Backdrop'
        : req.params.imageType === 'Primary'
          ? 'Primary'
          : null;
    if (!mediaType || !slot || !Number.isFinite(tmdbId) || tmdbId <= 0) {
      res.status(400).end();
      return;
    }
    const file = artwork.readFile(mediaType, tmdbId, slot);
    if (!file) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(file.filePath);
  });

  // Image proxy to Jellyfin (supports Primary, Backdrop, Thumb)
  router.get('/image/:itemId/:imageType', async (req, res) => {
    const maxWidth = Math.min(1920, Math.max(120, Number(req.query.w) || 800));
    try {
      const upstream = await jellyfin.fetchItemImage(
        req.params.itemId,
        req.params.imageType,
        maxWidth
      );
      if (!upstream.ok) {
        res.status(404).end();
        return;
      }
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(Buffer.from(await upstream.arrayBuffer()));
    } catch {
      res.status(404).end();
    }
  });

  // Unified live library: merges real Jellyfin libraries + shared Not Installed catalog
  router.get('/', requireAuth, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    try {
      const [views, resumeItems] = await Promise.all([
        jellyfin.getUserViews(session.userId, session.jellyfinToken),
        jellyfin.getResumeItems(session.userId, session.jellyfinToken),
      ]);

      const resumeBySeries = latestEpisodeBySeries(resumeItems);

      const allCatalog = catalog.list();
      const catalogByTmdb = new Map<string, CatalogMediaEntry>();
      for (const entry of allCatalog) {
        if (entry.tmdbId > 0) {
          catalogByTmdb.set(`${entry.category}:${entry.tmdbId}`, entry);
          catalogByTmdb.set(`tmdb:${entry.tmdbId}`, entry);
        }
      }

      const installedItems = [];
      const installedTmdbKeys = new Set<string>();

      for (const view of views) {
        const mapped = classifyView(view);
        if (!mapped) continue;
        const [jfItems, seriesBytes] = await Promise.all([
          jellyfin.getLibraryItems(session.userId, session.jellyfinToken, view.Id),
          jellyfin
            .getLibraryEpisodes(session.userId, session.jellyfinToken, view.Id)
            .then(sumSeriesBytes)
            .catch(() => new Map<string, number>()),
        ]);
        for (const jfItem of jfItems) {
          const item = mapJellyfinItem(
            jfItem,
            mapped.category,
            mapped.defaultFormat,
            resumeBySeries
          );
          if (jfItem.Type === 'Series') item.sizeGB = toGB(seriesBytes.get(jfItem.Id) || 0);
          if (addedDates && jfItem.Type === 'Movie' && item.tmdbId > 0) {
            const preservedAddedAt = addedDates.get('movie', item.tmdbId);
            if (preservedAddedAt) item.addedAt = preservedAddedAt;
          }
          if (!item.poster && item.tmdbId > 0) {
            const saved =
              catalogByTmdb.get(`${item.category}:${item.tmdbId}`) ||
              catalogByTmdb.get(`tmdb:${item.tmdbId}`);
            if (saved?.poster) {
              item.poster = saved.poster;
              if (!item.backdrop) item.backdrop = saved.backdrop || saved.poster;
            }
          }
          if (artwork && item.tmdbId > 0) {
            const mediaType: ArtworkMediaType = jfItem.Type === 'Movie' ? 'movie' : 'tv';
            const custom = artwork.getUrls(mediaType, item.tmdbId);
            if (custom.poster) item.poster = custom.poster;
            if (custom.backdrop) item.backdrop = custom.backdrop;
            if (custom.artworkBytes > 0) {
              (item as { artworkBytes?: number }).artworkBytes = custom.artworkBytes;
              if (session.isAdmin) {
                syncCustomArtworkToJellyfin(session.jellyfinToken, item.jellyfinId, mediaType, item.tmdbId);
              }
            }
          }
          installedItems.push(item);
          if (item.tmdbId > 0) {
            installedTmdbKeys.add(`${item.category}:${item.tmdbId}`);
          }
        }
      }

      // Append Not Installed shared catalog titles not already installed in Jellyfin
      const rawCatalog = allCatalog.filter(
        (e) => !installedTmdbKeys.has(`${e.category}:${e.tmdbId}`)
      );

      // Backfill real TMDB runtime, release date, status, and studio once for saved catalog entries
      await Promise.all(
        rawCatalog
          .filter((entry) => (!entry.runtimeVerified || !entry.metadataVerified) && entry.tmdbId > 0)
          .map(async (entry) => {
            const mediaType =
              entry.format === 'movie' || entry.format === 'anime-movie' ? 'movie' : 'tv';
            try {
              const detail = await seerr.getMediaDetail(mediaType, entry.tmdbId);
              if (detail) {
                const realRuntime =
                  detail.runtimeMin && detail.runtimeMin > 0 ? detail.runtimeMin : 0;
                catalog.updateMetadata(entry.tmdbId, mediaType, {
                  runtimeMin: realRuntime,
                  releaseDate: detail.releaseDate,
                  releaseStatus: detail.releaseStatus,
                  studio: detail.studio,
                  studios: detail.studios,
                });
                entry.runtimeMin = realRuntime;
                entry.runtimeVerified = true;
                entry.metadataVerified = true;
                if (detail.releaseDate) entry.releaseDate = detail.releaseDate;
                if (detail.releaseStatus) entry.releaseStatus = detail.releaseStatus;
                if (detail.studio) entry.studio = detail.studio;
                if (detail.studios) entry.studios = detail.studios;
              }
            } catch {
              // Seerr unavailable; keep existing entry until next refresh
            }
          })
      );

      const catalogOnly = rawCatalog.map((entry) => mapCatalogEntry(entry, artwork));

      res.json({
        items: [...installedItems, ...catalogOnly],
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not load library';
      res.status(502).json({ error: message });
    }
  });

  // Load full real episodes + storage size for a Jellyfin series or movie
  router.get('/:jellyfinId/detail', requireAuth, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const jellyfinId = String(req.params.jellyfinId);
    try {
      const jfItem = await jellyfin.getItem(session.userId, session.jellyfinToken, jellyfinId);
      if (jfItem.Type !== 'Series') {
        res.json({
          episodes: [],
          sizeGB: jfItem.MediaSources?.[0]?.Size
            ? Number((jfItem.MediaSources[0].Size / 1024 ** 3).toFixed(1))
            : undefined,
          ...watchStateOf(jfItem),
        });
        return;
      }

      const eps = await jellyfin.getSeriesEpisodes(session.userId, session.jellyfinToken, jellyfinId);
      let totalBytes = 0;

      const episodes = eps.map((ep) => {
        const src = ep.MediaSources?.[0];
        totalBytes += episodeBytes(ep);
        const durationMin = ep.RunTimeTicks
          ? Math.max(1, Math.round(ep.RunTimeTicks / TICKS_PER_MINUTE))
          : 0;
        const hasSub = src?.MediaStreams?.some((s) => s.Type === 'Subtitle');
        const subCodec = src?.MediaStreams?.find((s) => s.Type === 'Subtitle')?.Codec;

        return {
          jellyfinEpisodeId: ep.Id,
          season: ep.ParentIndexNumber || 1,
          number: ep.IndexNumber || 1,
          title: ep.Name || `Episode ${ep.IndexNumber || 1}`,
          overview: ep.Overview || '',
          durationMin,
          airDate: ep.PremiereDate?.slice(0, 10) || '',
          still: ep.ImageTags?.Primary
            ? `/api/library/image/${encodeURIComponent(ep.Id)}/Primary?w=600&tag=${encodeURIComponent(ep.ImageTags.Primary)}`
            : '',
          downloaded: true,
          watched: Boolean(ep.UserData?.Played),
          progressPct: progressPercent(ep),
          sizeGB: src?.Size ? src.Size / 1024 ** 3 : undefined,
          subtitles: hasSub ? `EN ${(subCodec || 'SUB').toUpperCase()}` : undefined,
        };
      });

      const seasonSet = new Set(episodes.map((e) => e.season));
      res.json({
        episodes,
        seasonsCount: Math.max(1, seasonSet.size),
        episodesCount: episodes.length,
        sizeGB: toGB(totalBytes),
        ...seriesWatchState(eps),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load item detail';
      res.status(502).json({ error: message });
    }
  });

  // Admin: list remote artwork candidates for Not Installed (catalog) titles
  router.get('/tmdb/:mediaType/:tmdbId/remote-images', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const mediaType: ArtworkMediaType = req.params.mediaType === 'movie' ? 'movie' : 'tv';
    const tmdbId = Number(req.params.tmdbId);
    const type: ArtworkSlot = req.query.type === 'Backdrop' ? 'Backdrop' : 'Primary';
    const title = typeof req.query.title === 'string' ? req.query.title.trim() : '';
    if (!Number.isFinite(tmdbId) || tmdbId <= 0) {
      res.status(400).json({ error: 'Valid tmdbId required' });
      return;
    }

    try {
      const [seerrOpts, jfSearch] = await Promise.all([
        seerr.getArtworkOptions(mediaType, tmdbId, type).catch(() => []),
        type === 'Primary'
          ? jellyfin.remoteSearch(session.jellyfinToken, mediaType, { name: title, tmdbId }).catch(() => [])
          : Promise.resolve([]),
      ]);

      const seen = new Set<string>();
      const images: Array<{
        url: string;
        thumbnailUrl: string;
        provider: string;
        width: number;
        height: number;
        language: string;
        rating: number;
      }> = [];

      for (const img of seerrOpts) {
        if (!img.url || seen.has(img.url)) continue;
        seen.add(img.url);
        images.push(img);
      }

      for (const hit of jfSearch) {
        const url = hit.ImageUrl?.trim();
        if (!url || !/^https?:\/\//i.test(url) || seen.has(url)) continue;
        seen.add(url);
        images.push({
          url,
          thumbnailUrl: url,
          provider: hit.SearchProviderName?.trim() || 'Remote',
          width: 0,
          height: 0,
          language: '',
          rating: 0,
        });
      }

      const providers = Array.from(new Set(images.map((i) => i.provider).filter(Boolean)));
      res.json({ images, providers });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load remote artwork';
      res.status(502).json({ error: message });
    }
  });

  // Admin: persist custom artwork (Cover or Background) for installed or Not Installed titles
  router.post('/artwork', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const { tmdbId: rawTmdbId, mediaType: rawMediaType, jellyfinId, type, imageUrl, dataUrl } = (req.body || {}) as {
      tmdbId?: number;
      mediaType?: string;
      jellyfinId?: string;
      type?: string;
      imageUrl?: string;
      dataUrl?: string;
    };
    const imageType: ArtworkSlot | null =
      type === 'Backdrop' ? 'Backdrop' : type === 'Primary' ? 'Primary' : null;
    if (!imageType) {
      res.status(400).json({ error: 'Image type must be Primary or Backdrop' });
      return;
    }
    const mediaType: ArtworkMediaType = rawMediaType === 'movie' ? 'movie' : 'tv';
    const tmdbId = Number(rawTmdbId || 0);
    const jfId = typeof jellyfinId === 'string' && jellyfinId.trim() ? jellyfinId.trim() : '';
    if ((!Number.isFinite(tmdbId) || tmdbId <= 0) && !jfId) {
      res.status(400).json({ error: 'Valid tmdbId or jellyfinId required' });
      return;
    }

    try {
      let image: { buffer: Buffer; contentType: string };
      if (typeof dataUrl === 'string' && dataUrl.length > 0) {
        const parsed = parseDataUrlImage(dataUrl);
        if (!parsed) {
          res.status(400).json({ error: 'Expected a PNG, JPEG, or WebP image under 6 MB' });
          return;
        }
        image = parsed;
      } else if (typeof imageUrl === 'string' && /^https?:\/\//i.test(imageUrl)) {
        image = await fetchImageBuffer(imageUrl);
      } else {
        res.status(400).json({ error: 'Provide either a remote artwork URL or an uploaded image' });
        return;
      }

      let resolvedTmdbId = tmdbId;
      let resolvedMediaType = mediaType;

      if (jfId) {
        await jellyfin.uploadItemImage(
          session.jellyfinToken,
          jfId,
          imageType,
          image.buffer.toString('base64'),
          image.contentType
        );
      }

      let freshJf: JellyfinItemDto | null = null;
      if (jfId) {
        freshJf = await jellyfin.getItem(session.userId, session.jellyfinToken, jfId).catch(() => null);
        if (freshJf) {
          if (resolvedTmdbId <= 0) resolvedTmdbId = Number(freshJf.ProviderIds?.Tmdb || 0);
          resolvedMediaType = freshJf.Type === 'Movie' ? 'movie' : 'tv';
        }
      }

      let customUrls: { poster?: string; backdrop?: string; artworkBytes: number } = {
        artworkBytes: 0,
      };
      if (artwork && resolvedTmdbId > 0) {
        const savedEntry = artwork.saveBuffer(
          resolvedMediaType,
          resolvedTmdbId,
          imageType,
          image.buffer,
          image.contentType
        );
        customUrls = artwork.getUrls(resolvedMediaType, resolvedTmdbId);
        const savedSlot = imageType === 'Backdrop' ? savedEntry.backdrop : savedEntry.primary;
        if (jfId && savedSlot) {
          syncedToJellyfin.add(`${jfId}:${imageType}:${savedSlot.updatedAt}`);
        }
      }

      const jfPrimary = freshJf?.ImageTags?.Primary
        ? `/api/library/image/${encodeURIComponent(freshJf.Id)}/Primary?w=500&tag=${encodeURIComponent(freshJf.ImageTags.Primary)}`
        : '';
      const jfBackdrop = freshJf?.BackdropImageTags?.[0]
        ? `/api/library/image/${encodeURIComponent(freshJf.Id)}/Backdrop?w=1280&tag=${encodeURIComponent(freshJf.BackdropImageTags[0])}`
        : '';

      const catEntry =
        resolvedTmdbId > 0
          ? catalog.list().find((e) => {
              const eType: ArtworkMediaType =
                e.format === 'movie' || e.format === 'anime-movie' ? 'movie' : 'tv';
              return e.tmdbId === resolvedTmdbId && eType === resolvedMediaType;
            })
          : undefined;

      const poster = customUrls.poster || jfPrimary || catEntry?.poster || '';
      const backdrop = customUrls.backdrop || jfBackdrop || catEntry?.backdrop || poster;
      res.json({ poster, backdrop, artworkBytes: customUrls.artworkBytes });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update artwork';
      res.status(502).json({ error: message });
    }
  });

  // Admin: list remote artwork candidates (Cover or Background) from Jellyfin providers
  router.get('/:jellyfinId/remote-images', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const jellyfinId = String(req.params.jellyfinId);
    const type = req.query.type === 'Backdrop' ? 'Backdrop' : 'Primary';
    try {
      const data = await jellyfin.getRemoteImages(session.jellyfinToken, jellyfinId, type);
      const images = (data.Images || [])
        .filter((img) => Boolean(img.Url && img.ProviderName))
        .map((img) => ({
          url: img.Url!,
          thumbnailUrl: img.ThumbnailUrl || img.Url!,
          provider: img.ProviderName!,
          width: img.Width || 0,
          height: img.Height || 0,
          language: (img.Language || '').trim().toLowerCase(),
          rating: typeof img.CommunityRating === 'number' ? Number(img.CommunityRating.toFixed(1)) : 0,
        }));
      const providers = Array.from(
        new Set(images.map((i) => i.provider).filter(Boolean))
      );
      res.json({ images, providers });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load remote artwork';
      res.status(502).json({ error: message });
    }
  });

  // Admin: apply a remote artwork URL or uploaded custom image (Cover or Background)
  router.post('/:jellyfinId/images', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const jellyfinId = String(req.params.jellyfinId);
    const { type, imageUrl, providerName, dataUrl } = (req.body || {}) as {
      type?: string;
      imageUrl?: string;
      providerName?: string;
      dataUrl?: string;
    };
    const imageType = type === 'Backdrop' ? 'Backdrop' : type === 'Primary' ? 'Primary' : null;
    if (!imageType) {
      res.status(400).json({ error: 'Image type must be Primary or Backdrop' });
      return;
    }

    try {
      if (typeof dataUrl === 'string' && dataUrl.length > 0) {
        const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,(.+)$/);
        if (!match) {
          res.status(400).json({ error: 'Expected a PNG, JPEG, or WebP image' });
          return;
        }
        const contentType = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
        await jellyfin.uploadItemImage(
          session.jellyfinToken,
          jellyfinId,
          imageType,
          match[2],
          contentType
        );
      } else if (
        typeof imageUrl === 'string' &&
        /^https?:\/\//i.test(imageUrl) &&
        typeof providerName === 'string' &&
        providerName.trim()
      ) {
        await jellyfin.downloadRemoteImage(
          session.jellyfinToken,
          jellyfinId,
          imageType,
          providerName.trim(),
          imageUrl
        );
      } else {
        res.status(400).json({ error: 'Provide either a remote artwork URL or an uploaded image' });
        return;
      }

      const fresh = await jellyfin.getItem(session.userId, session.jellyfinToken, jellyfinId);
      const tmdbId = Number(fresh.ProviderIds?.Tmdb || 0);
      const mediaType: ArtworkMediaType = fresh.Type === 'Movie' ? 'movie' : 'tv';
      let customUrls: { poster?: string; backdrop?: string; artworkBytes: number } = {
        artworkBytes: 0,
      };
      if (artwork && tmdbId > 0) {
        try {
          const parsed =
            typeof dataUrl === 'string' && dataUrl.length > 0
              ? parseDataUrlImage(dataUrl)
              : typeof imageUrl === 'string' && /^https?:\/\//i.test(imageUrl)
                ? await fetchImageBuffer(imageUrl)
                : null;
          if (parsed) {
            const savedEntry = artwork.saveBuffer(
              mediaType,
              tmdbId,
              imageType,
              parsed.buffer,
              parsed.contentType
            );
            customUrls = artwork.getUrls(mediaType, tmdbId);
            const savedSlot = imageType === 'Backdrop' ? savedEntry.backdrop : savedEntry.primary;
            if (savedSlot) {
              syncedToJellyfin.add(`${fresh.Id}:${imageType}:${savedSlot.updatedAt}`);
            }
          }
        } catch {
          // Best-effort local persistence when using legacy route
        }
      }

      const primaryTag = fresh.ImageTags?.Primary;
      const backdropTag = fresh.BackdropImageTags?.[0];
      const jfPoster = primaryTag
        ? `/api/library/image/${encodeURIComponent(fresh.Id)}/Primary?w=500&tag=${encodeURIComponent(primaryTag)}`
        : '';
      const jfBackdrop = backdropTag
        ? `/api/library/image/${encodeURIComponent(fresh.Id)}/Backdrop?w=1280&tag=${encodeURIComponent(backdropTag)}`
        : jfPoster;
      const poster = customUrls.poster || jfPoster;
      const backdrop = customUrls.backdrop || jfBackdrop || poster;
      res.json({ poster, backdrop, artworkBytes: customUrls.artworkBytes });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update artwork';
      res.status(502).json({ error: message });
    }
  });

  // Live TMDB detail (seasons, episodes, studio, cast, airing status) via Seerr
  router.get('/tmdb/:mediaType/:tmdbId', requireAuth, async (req, res) => {
    const mediaType = req.params.mediaType === 'movie' ? 'movie' : 'tv';
    const tmdbId = Number(req.params.tmdbId);
    if (!Number.isFinite(tmdbId) || tmdbId <= 0) {
      res.status(400).json({ error: 'Valid tmdbId required' });
      return;
    }
    try {
      const detail = await seerr.getMediaDetail(mediaType, tmdbId);
      if (!detail) {
        res.status(404).json({ error: 'TMDB metadata not found' });
        return;
      }
      catalog.updateMetadata(tmdbId, mediaType, {
        runtimeMin: detail.runtimeMin && detail.runtimeMin > 0 ? detail.runtimeMin : undefined,
        releaseDate: detail.releaseDate,
        releaseStatus: detail.releaseStatus,
        studio: detail.studio,
        studios: detail.studios,
      });
      res.json(detail);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load TMDB detail';
      res.status(502).json({ error: message });
    }
  });

  // Admin: add a Not Installed (0 MB) title to the shared server catalog
  router.post('/catalog', requireAdmin, (req, res) => {
    const body = req.body as Partial<CatalogMediaEntry>;
    if (!body.id || !body.title || !body.category || !body.format) {
      res.status(400).json({ error: 'Missing required catalog item fields' });
      return;
    }
    const isMovie = body.format === 'movie' || body.format === 'anime-movie';
    const releaseDate = (body.releaseDate || '').trim().slice(0, 10);
    const saved = catalog.upsert({
      id: body.id,
      tmdbId: Number(body.tmdbId || 0),
      category: body.category,
      format: body.format,
      title: body.title,
      year: body.year || releaseDate.slice(0, 4),
      releaseDate,
      rating: Number(body.rating || 0),
      poster: body.poster || '',
      backdrop: body.backdrop || body.poster || '',
      overview: body.overview || '',
      genres: Array.isArray(body.genres) ? body.genres : ['General'],
      runtimeMin: Number(body.runtimeMin || 0),
      runtimeVerified: Number(body.runtimeMin || 0) > 0,
      episodesCount: body.episodesCount,
      seasonsCount: body.seasonsCount,
      releaseStatus: resolveReleaseStatus(
        body.releaseStatus,
        releaseDate,
        isMovie ? 'movie' : 'tv'
      ),
      studio: body.studio || 'Unknown',
      studios: Array.isArray(body.studios) ? body.studios : undefined,
    });
    res.status(201).json({ item: mapCatalogEntry(saved, artwork) });
  });

  // Admin: remove a Not Installed title from the shared catalog
  router.delete('/catalog/:id', requireAdmin, (req, res) => {
    const id = String(req.params.id);
    if (artwork) {
      const target = catalog.list().find((e) => e.id === id || String(e.tmdbId) === id);
      if (target && target.tmdbId > 0) {
        const mediaType: ArtworkMediaType =
          target.format === 'movie' || target.format === 'anime-movie' ? 'movie' : 'tv';
        artwork.remove(mediaType, target.tmdbId);
      }
    }
    catalog.remove(id);
    res.json({ ok: true });
  });

  return router;
}
