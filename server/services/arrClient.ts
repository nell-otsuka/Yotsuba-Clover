import { CategoryTab } from '../types.js';
import { arrRequest, isMovieFormat } from './arrRequest.js';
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
  /** Empty for movies. */
  seasons: number[];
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
  seasonNumber?: number;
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
    },
    private readonly keyLoader: ServiceKeyLoader,
    private readonly qbit: QbitClient,
    private readonly seerr: SeerrClient
  ) {}

  async getQueue(): Promise<{ items: LiveQueueItemDto[]; totalSpeedMBs: number }> {
    const keys = this.keyLoader.getKeys();
    const [sonarrQ, radarrQ, torrents] = await Promise.all([
      keys.sonarr
        ? arrRequest<{ records?: ArrQueueRecord[] }>(
            `${this.urls.sonarr}/api/v3/queue?pageSize=1000&includeSeries=true`,
            keys.sonarr
          ).catch(() => ({ records: [] }))
        : Promise.resolve({ records: [] }),
      keys.radarr
        ? arrRequest<{ records?: ArrQueueRecord[] }>(
            `${this.urls.radarr}/api/v3/queue?pageSize=1000&includeMovie=true`,
            keys.radarr
          ).catch(() => ({ records: [] }))
        : Promise.resolve({ records: [] }),
      this.qbit.getTorrents().catch(() => []),
    ]);

    const qbitByHash = new Map<string, QbitTorrentDto>();
    for (const t of torrents) {
      qbitByHash.set(t.hash.toLowerCase(), t);
    }

    const items: LiveQueueItemDto[] = [];
    const seen = new Map<string, LiveQueueItemDto>();

    const mapRecord = (rec: ArrQueueRecord, source: 'sonarr' | 'radarr') => {
      const hashKey = rec.downloadId?.toLowerCase() || `${source}-${rec.id}`;
      const known = seen.get(hashKey);
      if (known) {
        if (rec.seasonNumber !== undefined && !known.seasons.includes(rec.seasonNumber)) {
          known.seasons.push(rec.seasonNumber);
        }
        return;
      }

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

      const item: LiveQueueItemDto = {
        id: `${source}-${rec.id}`,
        source,
        queueId: rec.id,
        arrMediaId: rec.movieId || rec.seriesId || 0,
        tmdbId: rec.movie?.tmdbId || rec.series?.tmdbId || 0,
        title: rec.movie?.title || rec.series?.title || rec.title || 'Downloading',
        category,
        seasons: rec.seasonNumber === undefined ? [] : [rec.seasonNumber],
        releaseTitle: rec.title || qb?.name || 'Fetching release...',
        downloadId: rec.downloadId,
        progressPct,
        speedMBs,
        etaMin,
        seeds: qb?.num_seeds || qb?.num_complete || 0,
        sizeGB: Number((totalBytes / 1024 ** 3).toFixed(1)),
        status: rec.status || qb?.state || 'downloading',
      };
      items.push(item);
      seen.set(hashKey, item);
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
    const isMovie = isMovieFormat(opts.format);

    let raw: ArrReleaseRecord[] = [];
    let source: 'sonarr' | 'radarr' | 'prowlarr' = isMovie ? 'radarr' : 'sonarr';

    if (isMovie && keys.radarr) {
      const movies = await arrRequest<{ id: number; tmdbId: number }[]>(
        `${this.urls.radarr}/api/v3/movie`,
        keys.radarr
      ).catch(() => []);
      const match = movies.find((m) => m.tmdbId === opts.tmdbId);
      if (match) {
        raw = await arrRequest<ArrReleaseRecord[]>(
          `${this.urls.radarr}/api/v3/release?movieId=${match.id}`,
          keys.radarr
        ).catch(() => []);
      }
    } else if (!isMovie && keys.sonarr) {
      const seriesList = await arrRequest<{ id: number; tmdbId?: number; title: string }[]>(
        `${this.urls.sonarr}/api/v3/series`,
        keys.sonarr
      ).catch(() => []);
      const match = seriesList.find(
        (s) => s.tmdbId === opts.tmdbId || s.title.toLowerCase() === opts.title.toLowerCase()
      );
      if (match) {
        const seasonQ = opts.seasonNumber ? `&seasonNumber=${opts.seasonNumber}` : '';
        raw = await arrRequest<ArrReleaseRecord[]>(
          `${this.urls.sonarr}/api/v3/release?seriesId=${match.id}${seasonQ}`,
          keys.sonarr
        ).catch(() => []);
      }
    }

    // Fallback to Prowlarr direct search if title isn't added in Sonarr/Radarr yet
    if (raw.length === 0 && keys.prowlarr) {
      source = 'prowlarr';
      const prowlarrHits = await arrRequest<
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
    const isMovie = isMovieFormat(opts.format);

    if (opts.source === 'radarr' && keys.radarr && opts.guid) {
      await arrRequest(`${this.urls.radarr}/api/v3/release`, keys.radarr, {
        method: 'POST',
        body: { guid: opts.guid, indexerId: opts.indexerId },
      });
      return;
    }
    if (opts.source === 'sonarr' && keys.sonarr && opts.guid) {
      await arrRequest(`${this.urls.sonarr}/api/v3/release`, keys.sonarr, {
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

  async downloadSeason(opts: { tmdbId: number; title: string; seasonNumber: number }): Promise<void> {
    const keys = this.keyLoader.getKeys();
    if (keys.sonarr) {
      const allSeries = await arrRequest<
        { id: number; tmdbId?: number; title: string; seasons?: { seasonNumber: number; monitored: boolean }[] }[]
      >(`${this.urls.sonarr}/api/v3/series`, keys.sonarr).catch(() => []);
      const series = allSeries.find(
        (s) => s.tmdbId === opts.tmdbId || s.title.toLowerCase() === opts.title.toLowerCase()
      );
      if (series) {
        const updatedSeasons = (series.seasons || []).map((s) =>
          s.seasonNumber === opts.seasonNumber ? { ...s, monitored: true } : s
        );
        await arrRequest(`${this.urls.sonarr}/api/v3/series/${series.id}`, keys.sonarr, {
          method: 'PUT',
          body: { ...series, seasons: updatedSeasons },
        }).catch(() => {});
        await arrRequest(`${this.urls.sonarr}/api/v3/command`, keys.sonarr, {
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
        ? arrRequest<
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
        ? arrRequest<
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
    await arrRequest(`${this.urls.prowlarr}/api/v1/command`, prowlarr, {
      method: 'POST',
      body: { name: 'ApplicationIndexerSync' },
    });
  }

  private async getTorrentIndexers(apiKey: string): Promise<ProwlarrIndexerRecord[]> {
    const indexers = await arrRequest<ProwlarrIndexerRecord[]>(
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
      arrRequest<{ id: number; minimumSeeders: number }[]>(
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
    await arrRequest(`${this.urls.prowlarr}/api/v1/indexer/bulk`, prowlarr, {
      method: 'PUT',
      body: { ids, minimumSeeders: minSeeders },
    });
    await this.syncProwlarrIndexers();
  }

  async triggerBazarrSubtitles(opts: { tmdbId: number; format: string }): Promise<void> {
    const { bazarr } = this.keyLoader.getKeys();
    if (!bazarr) throw new Error('Bazarr API key unavailable');
    const isMovie = isMovieFormat(opts.format);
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
