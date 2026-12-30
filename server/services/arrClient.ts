import type { CategoryTab } from '../types.js';
import { describeEpisode, pickUpcoming } from '../utils/upcoming.js';
import { arrRequest } from './arrRequest.js';
import type { ServiceKeyLoader } from './serviceKeyLoader.js';
import type { SeriesNumbers } from './seriesNumbers.js';

export interface LiveScheduleEventDto {
  id: string;
  mediaId: string;
  tmdbId: number;
  arrId: number;
  source: 'sonarr' | 'radarr' | 'anilist';
  title: string;
  category: CategoryTab;
  subtitle: string;
  airDate: string;
  poster: string;
  monitored: boolean;
  isInstalled?: boolean;
  /** Its series in Sonarr. */
  series?: { id: number; tvdbId: number };
  /** AniList has the dates of this one too. */
  isLinked?: boolean;
}

const CALENDAR_DAYS = 365;
const CALENDAR_TIMEOUT_MS = 15_000;
const SYNC_TIMEOUT_MS = 30_000;
const POSTERS_TIMEOUT_MS = 4000;
const POSTERS_TTL_MS = 60_000;

type SonarrSeries = {
  tmdbId?: number;
  seasons?: {
    seasonNumber: number;
    images?: { coverType: string; remoteUrl?: string }[];
  }[];
};

type SonarrCalendarEntry = {
  id: number;
  seriesId: number;
  seasonNumber: number;
  episodeNumber: number;
  title?: string;
  airDateUtc?: string;
  monitored: boolean;
  hasFile?: boolean;
  series?: {
    tmdbId?: number;
    tvdbId?: number;
    title: string;
    path?: string;
    images?: { coverType: string; remoteUrl?: string }[];
  };
};

type RadarrCalendarEntry = {
  id: number;
  tmdbId?: number;
  title: string;
  path?: string;
  digitalRelease?: string;
  inCinemas?: string;
  hasFile?: boolean;
  monitored: boolean;
  images?: { coverType: string; remoteUrl?: string }[];
};

function findPosterUrl(images?: { coverType: string; remoteUrl?: string }[]): string {
  return images?.find((i) => i.coverType === 'poster')?.remoteUrl || '';
}

function mapSonarrEvent(ep: SonarrCalendarEntry): LiveScheduleEventDto | null {
  const tmdbId = ep.series?.tmdbId;
  if (!tmdbId || tmdbId <= 0 || !ep.airDateUtc) return null;
  const isAnime = (ep.series?.path || '').toLowerCase().includes('anime');
  return {
    id: `sonarr-ep-${ep.id}`,
    mediaId: `tmdb-tv-${tmdbId}`,
    tmdbId,
    arrId: ep.id,
    source: 'sonarr',
    title: ep.series?.title || 'Upcoming Series',
    category: isAnime ? 'anime' : 'tv',
    subtitle: describeEpisode(ep.seasonNumber, ep.episodeNumber, ep.title),
    airDate: ep.airDateUtc,
    poster: findPosterUrl(ep.series?.images),
    monitored: ep.monitored,
    isInstalled: ep.hasFile,
    series: { id: ep.seriesId, tvdbId: ep.series?.tvdbId ?? 0 },
  };
}

function mapRadarrEvent(mv: RadarrCalendarEntry, start: string): LiveScheduleEventDto | null {
  if (!mv.tmdbId || mv.tmdbId <= 0 || mv.hasFile) return null;
  const airIso = [mv.digitalRelease, mv.inCinemas].find((date) => date && date >= start);
  if (!airIso) return null;
  const isAnime = (mv.path || '').toLowerCase().includes('anime');
  return {
    id: `radarr-mv-${mv.id}`,
    mediaId: `tmdb-movie-${mv.tmdbId}`,
    tmdbId: mv.tmdbId,
    arrId: mv.id,
    source: 'radarr',
    title: mv.title,
    category: isAnime ? 'anime' : 'movies',
    subtitle: airIso === mv.digitalRelease ? 'Digital Release' : 'Theatrical Release',
    airDate: airIso,
    poster: findPosterUrl(mv.images),
    monitored: mv.monitored,
  };
}

function readCalendarSettled<T>(
  result: PromiseSettledResult<unknown> | null,
  serviceName: string
): T[] {
  if (!result) return [];
  if (result.status === 'rejected') {
    console.warn(`[arrClient] ${serviceName} calendar failed:`, result.reason);
    return [];
  }
  return result.value as T[];
}

function groupAndSortUpcoming(events: LiveScheduleEventDto[]): LiveScheduleEventDto[] {
  const byTitle = new Map<string, LiveScheduleEventDto[]>();
  for (const event of events) {
    byTitle.set(event.mediaId, [...(byTitle.get(event.mediaId) ?? []), event]);
  }
  return [...byTitle.values()]
    .flatMap((own) => pickUpcoming(own))
    .sort((a, b) => Date.parse(a.airDate) - Date.parse(b.airDate));
}

export class ArrClient {
  private series?: { at: number; list: Promise<SonarrSeries[]> };

  constructor(
    private readonly urls: {
      sonarr: string;
      radarr: string;
      prowlarr: string;
    },
    private readonly keyLoader: ServiceKeyLoader,
    private readonly numbers?: SeriesNumbers
  ) {}

  private async resolveCalendarKeys() {
    let keys = this.keyLoader.getKeys();
    if ((!keys.sonarr || !keys.radarr) && typeof this.keyLoader.ensureKeys === 'function') {
      keys = await this.keyLoader.ensureKeys();
    }
    return keys;
  }

  /**
   * The next three weeks, and the next release of every title that has none in them.
   * `isComplete` is false when only one of Sonarr and Radarr answered.
   */
  async getCalendar(
    adapt: (events: LiveScheduleEventDto[]) => Promise<LiveScheduleEventDto[]> = async (events) => events
  ): Promise<{ events: LiveScheduleEventDto[]; isComplete: boolean }> {
    const keys = await this.resolveCalendarKeys();
    const start = new Date().toISOString().slice(0, 10);
    const end = new Date(Date.now() + CALENDAR_DAYS * 86_400_000).toISOString().slice(0, 10);

    const queries: Promise<unknown>[] = [];
    const sonarrIdx = keys.sonarr
      ? queries.push(
          arrRequest<SonarrCalendarEntry[]>(
            `${this.urls.sonarr}/api/v3/calendar?start=${start}&end=${end}&includeSeries=true&unmonitored=true`,
            keys.sonarr,
            { service: 'Sonarr', timeoutMs: CALENDAR_TIMEOUT_MS }
          )
        ) - 1
      : -1;
    const radarrIdx = keys.radarr
      ? queries.push(
          arrRequest<RadarrCalendarEntry[]>(
            `${this.urls.radarr}/api/v3/calendar?start=${start}&end=${end}`,
            keys.radarr,
            { service: 'Radarr', timeoutMs: CALENDAR_TIMEOUT_MS }
          )
        ) - 1
      : -1;

    if (queries.length === 0) return { events: [], isComplete: true };
    const settled = await Promise.allSettled(queries);
    if (settled.every((r) => r.status === 'rejected')) {
      throw (settled[0] as PromiseRejectedResult).reason;
    }

    const sonarrCal = readCalendarSettled<SonarrCalendarEntry>(
      sonarrIdx >= 0 ? settled[sonarrIdx] : null,
      'Sonarr'
    );
    const radarrCal = readCalendarSettled<RadarrCalendarEntry>(
      radarrIdx >= 0 ? settled[radarrIdx] : null,
      'Radarr'
    );

    const events = [
      ...(await this.withTmdbIds(sonarrCal)).map(mapSonarrEvent),
      ...radarrCal.map((mv) => mapRadarrEvent(mv, start)),
    ].filter((event): event is LiveScheduleEventDto => event !== null);

    return {
      events: groupAndSortUpcoming(await adapt(events)),
      isComplete: settled.every((r) => r.status === 'fulfilled'),
    };
  }

  private async withTmdbIds(entries: SonarrCalendarEntry[]): Promise<SonarrCalendarEntry[]> {
    if (!this.numbers) return entries;
    const series = await this.numbers.fill(entries.map((ep) => ep.series ?? { title: '' }));
    return entries.map((ep, i) => ({ ...ep, series: ep.series && series[i] }));
  }

  /** The poster of each season of a series that is in Sonarr. */
  async getSeasonPosters(tmdbId: number): Promise<Map<number, string>> {
    const key = this.keyLoader.getKeys().sonarr;
    if (!key) return new Map();
    if (!this.series || Date.now() - this.series.at > POSTERS_TTL_MS) {
      const list = arrRequest<SonarrSeries[]>(
        `${this.urls.sonarr}/api/v3/series?includeSeasonImages=true`,
        key,
        { service: 'Sonarr', timeoutMs: POSTERS_TIMEOUT_MS }
      );
      this.series = { at: Date.now(), list };
    }
    const { list } = this.series;
    try {
      const seasons = (await list).find((s) => s.tmdbId === tmdbId)?.seasons ?? [];
      return new Map(
        seasons.flatMap(({ seasonNumber, images }) => {
          const url = images?.find((i) => i.coverType === 'poster')?.remoteUrl;
          return url ? [[seasonNumber, url] as const] : [];
        })
      );
    } catch {
      // Only a picture, so the one of the whole title is shown until it answers again
      if (this.series?.list === list) this.series = undefined;
      return new Map();
    }
  }

  async syncProwlarrIndexers(): Promise<void> {
    let { prowlarr } = this.keyLoader.getKeys();
    if (!prowlarr && typeof this.keyLoader.ensureKeys === 'function') {
      ({ prowlarr } = await this.keyLoader.ensureKeys());
    }
    if (!prowlarr) throw new Error('Prowlarr is not connected');
    await arrRequest(`${this.urls.prowlarr}/api/v1/command`, prowlarr, {
      method: 'POST',
      service: 'Prowlarr',
      body: { name: 'ApplicationIndexerSync' },
      timeoutMs: SYNC_TIMEOUT_MS,
    });
  }
}
