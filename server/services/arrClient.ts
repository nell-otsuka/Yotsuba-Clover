import { CategoryTab } from '../types.js';
import { arrRequest } from './arrRequest.js';
import { ServiceKeyLoader } from './serviceKeyLoader.js';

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
    },
    private readonly keyLoader: ServiceKeyLoader
  ) {}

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
}
