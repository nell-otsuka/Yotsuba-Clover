import { CategoryTab } from '../types.js';
import { QbitClient, QbitTorrentDto } from './qbitClient.js';
import { SeerrClient } from './seerrClient.js';
import { ServiceKeyLoader } from './serviceKeyLoader.js';

export interface LiveQueueItemDto {
  id: string;
  source: 'sonarr' | 'radarr';
  queueId: number;
  arrMediaId: number;
  tmdbId: number;
  title: string;
  category: CategoryTab;
  releaseTitle: string;
  downloadId?: string;
  progressPct: number;
  speedMBs: number;
  etaMin: number;
  seeds: number;
  sizeGB: number;
  status: string;
}

export interface LiveReleaseDto {
  id: string;
  guid: string;
  indexerId: number;
  source: 'sonarr' | 'radarr' | 'prowlarr';
  title: string;
  indexer: string;
  quality: string;
  sizeGB: number;
  seeders: number;
  score: number;
  tags: string[];
  recommended?: boolean;
}

export interface DownloadSettings {
  /** Null when indexers use different values. */
  minSeeders: number | null;
}

interface ProwlarrIndexerRecord {
  id: number;
  protocol?: string;
  appProfileId?: number;
  fields?: { name: string; value?: unknown }[];
}

interface ArrSearchBody {
  seriesId?: number;
  movieIds?: number[];
}

interface ArrSearchCommand {
  name: string;
  status: string;
  body?: ArrSearchBody;
}

/** Searches usually take a few seconds. Some run for minutes, and nobody should wait that long. */
const SEARCH_WAIT_MS = 15_000;

export interface LiveScheduleEventDto {
  id: string;
  mediaId: string;
  tmdbId: number;
  arrId: number;
  source: 'sonarr' | 'radarr';
  title: string;
  category: CategoryTab;
  subtitle: string;
  airDate: string;
  countdown: string;
  poster: string;
  monitored: boolean;
}

interface ArrQueueRecord {
  id: number;
  movieId?: number;
  seriesId?: number;
  title?: string;
  downloadId?: string;
  size?: number;
  sizeleft?: number;
  status?: string;
  movie?: { id: number; tmdbId?: number; title?: string; path?: string };
  series?: { id: number; tmdbId?: number; tvdbId?: number; title?: string; path?: string };
}

interface ArrReleaseRecord {
  guid?: string;
  indexerId?: number;
  title?: string;
  indexer?: string;
  size?: number;
  seeders?: number;
  customFormatScore?: number;
  quality?: { quality?: { name?: string } };
  customFormats?: { name?: string }[];
  languages?: { name?: string }[];
  rejected?: boolean;
}

export function formatCountdownLabel(isoDate: string, nowMs = Date.now()): string {
  const diffMs = new Date(isoDate).getTime() - nowMs;
  if (Number.isNaN(diffMs)) return 'Soon';
  if (diffMs <= 0) return 'Aired';
  const totalHours = Math.round(diffMs / 3_600_000);
  if (totalHours < 24) return `In ${Math.max(1, totalHours)}h`;
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return remHours > 0 ? `In ${days}d ${remHours}h` : `In ${days}d`;
}

export class ArrClient {
  constructor(
    private readonly urls: {
      sonarr: string;
      radarr: string;
      prowlarr: string;
      bazarr: string;
      jellyfin: string;
    },
    private readonly keyLoader: ServiceKeyLoader,
    private readonly qbit: QbitClient,
    private readonly seerr: SeerrClient
  ) {}

  private async reqJson<T>(
    url: string,
    apiKey: string,
    opts?: { method?: string; body?: unknown }
  ): Promise<T> {
    const res = await fetch(url, {
      method: opts?.method || 'GET',
      headers: {
        'X-Api-Key': apiKey,
        ...(opts?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Arr ${opts?.method || 'GET'} failed (${res.status}): ${txt.slice(0, 140)}`);
    }
    const ct = res.headers.get('content-type') || '';
    return (ct.includes('application/json') ? res.json() : {}) as Promise<T>;
  }

  private async refreshJellyfinBestEffort() {
    const { jellyfin } = this.keyLoader.getKeys();
    if (!jellyfin) return;
    await fetch(`${this.urls.jellyfin}/Library/Refresh`, {
      method: 'POST',
      headers: { Authorization: `MediaBrowser Token="${jellyfin}"` },
    }).catch(() => {});
  }

  async getQueue(): Promise<{ items: LiveQueueItemDto[]; totalSpeedMBs: number }> {
    const keys = this.keyLoader.getKeys();
    const [sonarrQ, radarrQ, torrents] = await Promise.all([
      keys.sonarr
        ? this.reqJson<{ records?: ArrQueueRecord[] }>(
            `${this.urls.sonarr}/api/v3/queue?pageSize=100&includeSeries=true`,
            keys.sonarr
          ).catch(() => ({ records: [] }))
        : Promise.resolve({ records: [] }),
      keys.radarr
        ? this.reqJson<{ records?: ArrQueueRecord[] }>(
            `${this.urls.radarr}/api/v3/queue?pageSize=100&includeMovie=true`,
            keys.radarr
          ).catch(() => ({ records: [] }))
        : Promise.resolve({ records: [] }),
      this.qbit.getTorrents(),
    ]);

    const qbitByHash = new Map<string, QbitTorrentDto>();
    for (const t of torrents) {
      qbitByHash.set(t.hash.toLowerCase(), t);
    }

    const items: LiveQueueItemDto[] = [];
    const seen = new Set<string>();

    const mapRecord = (rec: ArrQueueRecord, source: 'sonarr' | 'radarr') => {
      const hashKey = rec.downloadId?.toLowerCase() || `${source}-${rec.id}`;
      if (seen.has(hashKey)) return;
      seen.add(hashKey);

      const qb = rec.downloadId ? qbitByHash.get(rec.downloadId.toLowerCase()) : undefined;
      const totalBytes = qb?.size || rec.size || 0;
      const pctFromArr =
        rec.size && rec.size > 0
          ? Math.round(((rec.size - (rec.sizeleft || 0)) / rec.size) * 100)
          : 0;
      const progressPct = qb ? Math.round(qb.progress * 100) : pctFromArr;
      const speedMBs = qb ? Number((qb.dlspeed / (1024 * 1024)).toFixed(1)) : 0;
      const etaMin =
        qb && qb.eta > 0 && qb.eta < 8_640_000 ? Math.max(1, Math.round(qb.eta / 60)) : 1;

      const mediaPath = (rec.series?.path || rec.movie?.path || '').toLowerCase();
      const category: CategoryTab = mediaPath.includes('anime')
        ? 'anime'
        : source === 'radarr'
        ? 'movies'
        : 'tv';

      items.push({
        id: `${source}-${rec.id}`,
        source,
        queueId: rec.id,
        arrMediaId: rec.movieId || rec.seriesId || 0,
        tmdbId: rec.movie?.tmdbId || rec.series?.tmdbId || 0,
        title: rec.movie?.title || rec.series?.title || rec.title || 'Downloading',
        category,
        releaseTitle: rec.title || qb?.name || 'Fetching release...',
        downloadId: rec.downloadId,
        progressPct,
        speedMBs,
        etaMin,
        seeds: qb?.num_seeds || qb?.num_complete || 0,
        sizeGB: Number((totalBytes / 1024 ** 3).toFixed(1)),
        status: rec.status || qb?.state || 'downloading',
      });
    };

    (sonarrQ.records || []).forEach((r) => mapRecord(r, 'sonarr'));
    (radarrQ.records || []).forEach((r) => mapRecord(r, 'radarr'));

    const totalSpeedMBs = Number(
      items.reduce((acc, it) => acc + it.speedMBs, 0).toFixed(1)
    );
    return { items, totalSpeedMBs };
  }

  async searchReleases(opts: {
    tmdbId: number;
    format: string;
    title: string;
    seasonNumber?: number;
  }): Promise<LiveReleaseDto[]> {
    const keys = this.keyLoader.getKeys();
    const isMovie = opts.format === 'movie' || opts.format === 'anime-movie';

    let raw: ArrReleaseRecord[] = [];
    let source: 'sonarr' | 'radarr' | 'prowlarr' = isMovie ? 'radarr' : 'sonarr';

    if (isMovie && keys.radarr) {
      const movies = await this.reqJson<{ id: number; tmdbId: number }[]>(
        `${this.urls.radarr}/api/v3/movie`,
        keys.radarr
      ).catch(() => []);
      const match = movies.find((m) => m.tmdbId === opts.tmdbId);
      if (match) {
        raw = await this.reqJson<ArrReleaseRecord[]>(
          `${this.urls.radarr}/api/v3/release?movieId=${match.id}`,
          keys.radarr
        ).catch(() => []);
      }
    } else if (!isMovie && keys.sonarr) {
      const seriesList = await this.reqJson<{ id: number; tmdbId?: number; title: string }[]>(
        `${this.urls.sonarr}/api/v3/series`,
        keys.sonarr
      ).catch(() => []);
      const match = seriesList.find(
        (s) => s.tmdbId === opts.tmdbId || s.title.toLowerCase() === opts.title.toLowerCase()
      );
      if (match) {
        const seasonQ = opts.seasonNumber ? `&seasonNumber=${opts.seasonNumber}` : '';
        raw = await this.reqJson<ArrReleaseRecord[]>(
          `${this.urls.sonarr}/api/v3/release?seriesId=${match.id}${seasonQ}`,
          keys.sonarr
        ).catch(() => []);
      }
    }

    // Fallback to Prowlarr direct search if title isn't added in Sonarr/Radarr yet
    if (raw.length === 0 && keys.prowlarr) {
      source = 'prowlarr';
      const prowlarrHits = await this.reqJson<
        { guid?: string; indexerId?: number; title?: string; indexer?: string; size?: number; seeders?: number }[]
      >(
        `${this.urls.prowlarr}/api/v1/search?query=${encodeURIComponent(opts.title)}&type=search`,
        keys.prowlarr
      ).catch(() => []);
      raw = prowlarrHits.slice(0, 25);
    }

    const mapped = raw
      .filter((r) => (r.seeders ?? 0) >= 3 && r.title)
      .sort((a, b) => {
        const scoreDiff = (b.customFormatScore || 0) - (a.customFormatScore || 0);
        return scoreDiff !== 0 ? scoreDiff : (b.seeders || 0) - (a.seeders || 0);
      })
      .slice(0, 15)
      .map((r, idx) => ({
        id: `${source}-${idx}-${r.guid || r.title}`,
        guid: r.guid || '',
        indexerId: r.indexerId || 0,
        source,
        title: r.title || 'Release',
        indexer: r.indexer || 'Prowlarr',
        quality: r.quality?.quality?.name || '1080p',
        sizeGB: Number(((r.size || 0) / 1024 ** 3).toFixed(1)),
        seeders: r.seeders || 0,
        score: r.customFormatScore || 0,
        tags: [
          ...(r.customFormats || []).map((cf) => cf.name || '').filter(Boolean),
          ...(r.languages || []).map((l) => l.name || '').filter(Boolean),
        ].slice(0, 4),
        recommended: idx === 0,
      }));

    return mapped;
  }

  async grabRelease(opts: {
    source: 'sonarr' | 'radarr' | 'prowlarr';
    guid: string;
    indexerId: number;
    tmdbId: number;
    format: string;
  }): Promise<void> {
    const keys = this.keyLoader.getKeys();
    const isMovie = opts.format === 'movie' || opts.format === 'anime-movie';

    if (opts.source === 'radarr' && keys.radarr && opts.guid) {
      await this.reqJson(`${this.urls.radarr}/api/v3/release`, keys.radarr, {
        method: 'POST',
        body: { guid: opts.guid, indexerId: opts.indexerId },
      });
      return;
    }
    if (opts.source === 'sonarr' && keys.sonarr && opts.guid) {
      await this.reqJson(`${this.urls.sonarr}/api/v3/release`, keys.sonarr, {
        method: 'POST',
        body: { guid: opts.guid, indexerId: opts.indexerId },
      });
      return;
    }

    // Fallback: route via Seerr so Sonarr/Radarr adds & auto-grabs best release
    await this.seerr.requestMedia({
      tmdbId: opts.tmdbId,
      mediaType: isMovie ? 'movie' : 'tv',
      isAnime: opts.format.startsWith('anime'),
    });
  }

  async swapTorrent(opts: {
    source: 'sonarr' | 'radarr';
    queueId: number;
    arrMediaId: number;
  }): Promise<void> {
    const keys = this.keyLoader.getKeys();
    if (opts.source === 'radarr' && keys.radarr) {
      await this.reqJson(
        `${this.urls.radarr}/api/v3/queue/${opts.queueId}?removeFromClient=true&blocklist=true`,
        keys.radarr,
        { method: 'DELETE' }
      );
      if (opts.arrMediaId) {
        await this.reqJson(`${this.urls.radarr}/api/v3/command`, keys.radarr, {
          method: 'POST',
          body: { name: 'MoviesSearch', movieIds: [opts.arrMediaId] },
        });
      }
      return;
    }
    if (opts.source === 'sonarr' && keys.sonarr) {
      await this.reqJson(
        `${this.urls.sonarr}/api/v3/queue/${opts.queueId}?removeFromClient=true&blocklist=true`,
        keys.sonarr,
        { method: 'DELETE' }
      );
      if (opts.arrMediaId) {
        await this.reqJson(`${this.urls.sonarr}/api/v3/command`, keys.sonarr, {
          method: 'POST',
          body: { name: 'SeriesSearch', seriesId: opts.arrMediaId },
        });
      }
    }
  }

  /** The queue lags behind by up to a minute, while the history lists every grab right away. */
  private async getGrabbedHashes(historyUrl: string, apiKey: string): Promise<string[]> {
    const records = await this.reqJson<{ eventType?: string; downloadId?: string }[]>(
      historyUrl,
      apiKey
    ).catch(() => []);
    return records.flatMap((r) => (r.eventType === 'grabbed' && r.downloadId ? [r.downloadId] : []));
  }

  /** A search that is still running can grab a release after the wipe, so give it time to finish. */
  private async waitForSearches(
    baseUrl: string,
    apiKey: string,
    isSameTitle: (body: ArrSearchBody) => boolean
  ): Promise<void> {
    const deadline = Date.now() + SEARCH_WAIT_MS;
    while (Date.now() < deadline) {
      const commands = await this.reqJson<ArrSearchCommand[]>(`${baseUrl}/api/v3/command`, apiKey).catch(
        () => []
      );
      const running = commands.some(
        (c) =>
          /Search$/.test(c.name) &&
          (c.status === 'queued' || c.status === 'started') &&
          isSameTitle(c.body ?? {})
      );
      if (!running) return;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }

  async cancelAndWipe(opts: {
    tmdbId: number;
    format: string;
    title: string;
    downloadId?: string;
  }): Promise<void> {
    const keys = this.keyLoader.getKeys();
    const isMovie = opts.format === 'movie' || opts.format === 'anime-movie';
    const hashesToDelete: string[] = opts.downloadId ? [opts.downloadId] : [];

    if (isMovie && keys.radarr) {
      const movies = await this.reqJson<{ id: number; tmdbId: number }[]>(
        `${this.urls.radarr}/api/v3/movie`,
        keys.radarr
      ).catch(() => []);
      const movie = movies.find((m) => m.tmdbId === opts.tmdbId);
      if (movie) {
        await this.waitForSearches(this.urls.radarr, keys.radarr, (b) =>
          Boolean(b.movieIds?.includes(movie.id))
        );
        hashesToDelete.push(
          ...(await this.getGrabbedHashes(
            `${this.urls.radarr}/api/v3/history/movie?movieId=${movie.id}`,
            keys.radarr
          ))
        );
        const q = await this.reqJson<{ records?: ArrQueueRecord[] }>(
          `${this.urls.radarr}/api/v3/queue?pageSize=200`,
          keys.radarr
        ).catch(() => ({ records: [] }));
        for (const r of (q.records || []).filter((x) => x.movieId === movie.id)) {
          if (r.downloadId) hashesToDelete.push(r.downloadId);
          await this.reqJson(
            `${this.urls.radarr}/api/v3/queue/${r.id}?removeFromClient=true&blocklist=false`,
            keys.radarr,
            { method: 'DELETE' }
          ).catch(() => {});
        }
        await this.qbit.deleteTorrents(hashesToDelete, true).catch(() => {});
        await this.reqJson(
          `${this.urls.radarr}/api/v3/movie/${movie.id}?deleteFiles=true&addImportExclusion=false`,
          keys.radarr,
          { method: 'DELETE' }
        ).catch(() => {});
      }
      await this.seerr.deleteMediaRecordByTmdb(opts.tmdbId, 'movie');
    } else if (!isMovie && keys.sonarr) {
      const allSeries = await this.reqJson<{ id: number; tmdbId?: number; title: string }[]>(
        `${this.urls.sonarr}/api/v3/series`,
        keys.sonarr
      ).catch(() => []);
      const series = allSeries.find(
        (s) => s.tmdbId === opts.tmdbId || s.title.toLowerCase() === opts.title.toLowerCase()
      );
      if (series) {
        await this.waitForSearches(this.urls.sonarr, keys.sonarr, (b) => b.seriesId === series.id);
        hashesToDelete.push(
          ...(await this.getGrabbedHashes(
            `${this.urls.sonarr}/api/v3/history/series?seriesId=${series.id}`,
            keys.sonarr
          ))
        );
        const q = await this.reqJson<{ records?: ArrQueueRecord[] }>(
          `${this.urls.sonarr}/api/v3/queue?pageSize=500`,
          keys.sonarr
        ).catch(() => ({ records: [] }));
        for (const r of (q.records || []).filter((x) => x.seriesId === series.id)) {
          if (r.downloadId) hashesToDelete.push(r.downloadId);
          await this.reqJson(
            `${this.urls.sonarr}/api/v3/queue/${r.id}?removeFromClient=true&blocklist=false`,
            keys.sonarr,
            { method: 'DELETE' }
          ).catch(() => {});
        }
        await this.qbit.deleteTorrents(hashesToDelete, true).catch(() => {});
        await this.reqJson(
          `${this.urls.sonarr}/api/v3/series/${series.id}?deleteFiles=true&addImportListExclusion=false`,
          keys.sonarr,
          { method: 'DELETE' }
        ).catch(() => {});
      }
      await this.seerr.deleteMediaRecordByTmdb(opts.tmdbId, 'tv');
    } else if (hashesToDelete.length > 0) {
      await this.qbit.deleteTorrents(hashesToDelete, true).catch(() => {});
    }

    await this.refreshJellyfinBestEffort();
  }

  async freeSpace(opts: {
    tmdbId: number;
    format: string;
    title: string;
    seasonNumber?: number;
  }): Promise<void> {
    const keys = this.keyLoader.getKeys();
    const isMovie = opts.format === 'movie' || opts.format === 'anime-movie';

    if (isMovie && keys.radarr) {
      const movies = await this.reqJson<{ id: number; tmdbId: number }[]>(
        `${this.urls.radarr}/api/v3/movie`,
        keys.radarr
      ).catch(() => []);
      const movie = movies.find((m) => m.tmdbId === opts.tmdbId);
      if (movie) {
        await this.reqJson(
          `${this.urls.radarr}/api/v3/movie/${movie.id}?deleteFiles=true&addImportExclusion=false`,
          keys.radarr,
          { method: 'DELETE' }
        );
      }
      await this.seerr.deleteMediaRecordByTmdb(opts.tmdbId, 'movie');
    } else if (!isMovie && keys.sonarr) {
      const allSeries = await this.reqJson<
        { id: number; tmdbId?: number; title: string; seasons?: { seasonNumber: number; monitored: boolean }[] }[]
      >(`${this.urls.sonarr}/api/v3/series`, keys.sonarr).catch(() => []);
      const series = allSeries.find(
        (s) => s.tmdbId === opts.tmdbId || s.title.toLowerCase() === opts.title.toLowerCase()
      );
      if (series) {
        if (opts.seasonNumber !== undefined) {
          const epFiles = await this.reqJson<{ id: number; seasonNumber: number }[]>(
            `${this.urls.sonarr}/api/v3/episodefile?seriesId=${series.id}`,
            keys.sonarr
          ).catch(() => []);
          for (const f of epFiles.filter((ef) => ef.seasonNumber === opts.seasonNumber)) {
            await this.reqJson(`${this.urls.sonarr}/api/v3/episodefile/${f.id}`, keys.sonarr, {
              method: 'DELETE',
            }).catch(() => {});
          }
        } else {
          await this.reqJson(
            `${this.urls.sonarr}/api/v3/series/${series.id}?deleteFiles=true&addImportListExclusion=false`,
            keys.sonarr,
            { method: 'DELETE' }
          );
          await this.seerr.deleteMediaRecordByTmdb(opts.tmdbId, 'tv');
        }
      }
    }

    await this.refreshJellyfinBestEffort();
  }

  async downloadSeason(opts: { tmdbId: number; title: string; seasonNumber: number }): Promise<void> {
    const keys = this.keyLoader.getKeys();
    if (keys.sonarr) {
      const allSeries = await this.reqJson<
        { id: number; tmdbId?: number; title: string; seasons?: { seasonNumber: number; monitored: boolean }[] }[]
      >(`${this.urls.sonarr}/api/v3/series`, keys.sonarr).catch(() => []);
      const series = allSeries.find(
        (s) => s.tmdbId === opts.tmdbId || s.title.toLowerCase() === opts.title.toLowerCase()
      );
      if (series) {
        const updatedSeasons = (series.seasons || []).map((s) =>
          s.seasonNumber === opts.seasonNumber ? { ...s, monitored: true } : s
        );
        await this.reqJson(`${this.urls.sonarr}/api/v3/series/${series.id}`, keys.sonarr, {
          method: 'PUT',
          body: { ...series, seasons: updatedSeasons },
        }).catch(() => {});
        await this.reqJson(`${this.urls.sonarr}/api/v3/command`, keys.sonarr, {
          method: 'POST',
          body: { name: 'SeasonSearch', seriesId: series.id, seasonNumber: opts.seasonNumber },
        });
        return;
      }
    }

    await this.seerr.requestMedia({
      tmdbId: opts.tmdbId,
      mediaType: 'tv',
      isAnime: true,
      seasons: [opts.seasonNumber],
    });
  }

  async getCalendar(days = 21): Promise<LiveScheduleEventDto[]> {
    const keys = this.keyLoader.getKeys();
    const start = new Date().toISOString().slice(0, 10);
    const end = new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

    const [sonarrCal, radarrCal] = await Promise.all([
      keys.sonarr
        ? this.reqJson<
            {
              id: number;
              seriesId: number;
              seasonNumber: number;
              episodeNumber: number;
              title?: string;
              airDateUtc?: string;
              monitored: boolean;
              series?: {
                tmdbId?: number;
                title: string;
                path?: string;
                images?: { coverType: string; remoteUrl?: string }[];
              };
            }[]
          >(
            `${this.urls.sonarr}/api/v3/calendar?start=${start}&end=${end}&includeSeries=true`,
            keys.sonarr
          ).catch(() => [])
        : Promise.resolve([]),
      keys.radarr
        ? this.reqJson<
            {
              id: number;
              tmdbId: number;
              title: string;
              path?: string;
              digitalRelease?: string;
              inCinemas?: string;
              monitored: boolean;
              images?: { coverType: string; remoteUrl?: string }[];
            }[]
          >(`${this.urls.radarr}/api/v3/calendar?start=${start}&end=${end}`, keys.radarr).catch(
            () => []
          )
        : Promise.resolve([]),
    ]);

    const events: LiveScheduleEventDto[] = [];

    for (const ep of sonarrCal) {
      const airIso = ep.airDateUtc || new Date().toISOString();
      const poster =
        ep.series?.images?.find((i) => i.coverType === 'poster')?.remoteUrl || '';
      const isAnime = (ep.series?.path || '').toLowerCase().includes('anime');
      events.push({
        id: `sonarr-ep-${ep.id}`,
        mediaId: `tmdb-tv-${ep.series?.tmdbId || ep.seriesId}`,
        tmdbId: ep.series?.tmdbId || 0,
        arrId: ep.id,
        source: 'sonarr',
        title: ep.series?.title || 'Upcoming Series',
        category: isAnime ? 'anime' : 'tv',
        subtitle: `S${ep.seasonNumber} · E${ep.episodeNumber} - ${ep.title || 'New Episode'}`,
        airDate: airIso,
        countdown: formatCountdownLabel(airIso),
        poster,
        monitored: ep.monitored,
      });
    }

    for (const mv of radarrCal) {
      const airIso = mv.digitalRelease || mv.inCinemas || new Date().toISOString();
      const poster = mv.images?.find((i) => i.coverType === 'poster')?.remoteUrl || '';
      const isAnime = (mv.path || '').toLowerCase().includes('anime');
      events.push({
        id: `radarr-mv-${mv.id}`,
        mediaId: `tmdb-movie-${mv.tmdbId}`,
        tmdbId: mv.tmdbId,
        arrId: mv.id,
        source: 'radarr',
        title: mv.title,
        category: isAnime ? 'anime' : 'movies',
        subtitle: mv.digitalRelease ? 'Digital Release' : 'Theatrical Release',
        airDate: airIso,
        countdown: formatCountdownLabel(airIso),
        poster,
        monitored: mv.monitored,
      });
    }

    return events;
  }

  async syncProwlarrIndexers(): Promise<void> {
    const { prowlarr } = this.keyLoader.getKeys();
    if (!prowlarr) throw new Error('Prowlarr API key unavailable');
    await this.reqJson(`${this.urls.prowlarr}/api/v1/command`, prowlarr, {
      method: 'POST',
      body: { name: 'ApplicationIndexerSync' },
    });
  }

  private async getTorrentIndexers(apiKey: string): Promise<ProwlarrIndexerRecord[]> {
    const indexers = await this.reqJson<ProwlarrIndexerRecord[]>(
      `${this.urls.prowlarr}/api/v1/indexer`,
      apiKey
    );
    return indexers.filter((i) => i.protocol === 'torrent');
  }

  async getDownloadSettings(): Promise<DownloadSettings> {
    const { prowlarr } = this.keyLoader.getKeys();
    if (!prowlarr) throw new Error('Prowlarr API key unavailable');
    const [indexers, profiles] = await Promise.all([
      this.getTorrentIndexers(prowlarr),
      this.reqJson<{ id: number; minimumSeeders: number }[]>(
        `${this.urls.prowlarr}/api/v1/appprofile`,
        prowlarr
      ),
    ]);
    const values = new Set(
      indexers.map((i) => {
        const own = i.fields?.find((f) => f.name === 'torrentBaseSettings.appMinimumSeeders')?.value;
        return typeof own === 'number'
          ? own
          : profiles.find((p) => p.id === i.appProfileId)?.minimumSeeders ?? null;
      })
    );
    return { minSeeders: values.size === 1 ? [...values][0] : null };
  }

  /** Prowlarr holds the value and passes it on to Sonarr and Radarr. */
  async updateDownloadSettings({ minSeeders }: { minSeeders: number }): Promise<void> {
    const { prowlarr } = this.keyLoader.getKeys();
    if (!prowlarr) throw new Error('Prowlarr API key unavailable');
    const ids = (await this.getTorrentIndexers(prowlarr)).map((i) => i.id);
    if (ids.length === 0) throw new Error('No torrent indexers in Prowlarr');
    await this.reqJson(`${this.urls.prowlarr}/api/v1/indexer/bulk`, prowlarr, {
      method: 'PUT',
      body: { ids, minimumSeeders: minSeeders },
    });
    await this.syncProwlarrIndexers();
  }

  async triggerBazarrSubtitles(opts: { tmdbId: number; format: string }): Promise<void> {
    const { bazarr } = this.keyLoader.getKeys();
    if (!bazarr) throw new Error('Bazarr API key unavailable');
    const isMovie = opts.format === 'movie' || opts.format === 'anime-movie';
    // Trigger Bazarr's wanted subtitle search task
    await fetch(
      `${this.urls.bazarr}/api/system/tasks`,
      {
        method: 'POST',
        headers: {
          'X-API-KEY': bazarr,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          taskid: isMovie ? 'wanted_search_missing_subtitles_movies' : 'wanted_search_missing_subtitles_series',
        }),
      }
    );
  }
}
