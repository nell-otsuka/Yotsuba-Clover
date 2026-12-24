import { CategoryTab } from '../types.js';
import { arrRequest } from './arrRequest.js';
import { ServiceKeyLoader } from './serviceKeyLoader.js';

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

const CALENDAR_TIMEOUT_MS = 15_000;
const SYNC_TIMEOUT_MS = 30_000;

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
    let keys = this.keyLoader.getKeys();
    if ((!keys.sonarr || !keys.radarr) && typeof this.keyLoader.ensureKeys === 'function') {
      keys = await this.keyLoader.ensureKeys();
    }
    const start = new Date().toISOString().slice(0, 10);
    const end = new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

    type SonarrCalendarEntry = {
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
    };
    type RadarrCalendarEntry = {
      id: number;
      tmdbId?: number;
      title: string;
      path?: string;
      digitalRelease?: string;
      inCinemas?: string;
      monitored: boolean;
      images?: { coverType: string; remoteUrl?: string }[];
    };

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

    if (queries.length === 0) return [];
    const settled = await Promise.allSettled(queries);
    if (settled.every((r) => r.status === 'rejected')) {
      throw (settled[0] as PromiseRejectedResult).reason;
    }

    const sonarrResult = sonarrIdx >= 0 ? settled[sonarrIdx] : null;
    if (sonarrResult?.status === 'rejected') {
      console.warn('[arrClient] Sonarr calendar failed:', sonarrResult.reason);
    }
    const radarrResult = radarrIdx >= 0 ? settled[radarrIdx] : null;
    if (radarrResult?.status === 'rejected') {
      console.warn('[arrClient] Radarr calendar failed:', radarrResult.reason);
    }

    const sonarrCal =
      sonarrResult?.status === 'fulfilled' ? (sonarrResult.value as SonarrCalendarEntry[]) : [];
    const radarrCal =
      radarrResult?.status === 'fulfilled' ? (radarrResult.value as RadarrCalendarEntry[]) : [];

    const events: LiveScheduleEventDto[] = [];

    for (const ep of sonarrCal) {
      const tmdbId = ep.series?.tmdbId;
      if (!tmdbId || tmdbId <= 0 || !ep.airDateUtc) continue;
      // Specials nobody asked for are only noise
      if (!ep.monitored && ep.seasonNumber === 0) continue;
      const poster = ep.series?.images?.find((i) => i.coverType === 'poster')?.remoteUrl || '';
      const isAnime = (ep.series?.path || '').toLowerCase().includes('anime');
      events.push({
        id: `sonarr-ep-${ep.id}`,
        mediaId: `tmdb-tv-${tmdbId}`,
        tmdbId,
        arrId: ep.id,
        source: 'sonarr',
        title: ep.series?.title || 'Upcoming Series',
        category: isAnime ? 'anime' : 'tv',
        subtitle: `S${ep.seasonNumber}·E${ep.episodeNumber} - ${ep.title || 'New Episode'}`,
        airDate: ep.airDateUtc,
        countdown: formatCountdownLabel(ep.airDateUtc),
        poster,
        monitored: ep.monitored,
      });
    }

    for (const mv of radarrCal) {
      if (!mv.tmdbId || mv.tmdbId <= 0) continue;
      const airIso = mv.digitalRelease || mv.inCinemas;
      if (!airIso) continue;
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

    events.sort((a, b) => {
      const ta = Date.parse(a.airDate);
      const tb = Date.parse(b.airDate);
      const aValid = Number.isFinite(ta);
      const bValid = Number.isFinite(tb);
      if (aValid && bValid) return ta - tb;
      if (aValid) return -1;
      if (bValid) return 1;
      return a.airDate.localeCompare(b.airDate);
    });

    return events;
  }

  async syncProwlarrIndexers(): Promise<void> {
    let { prowlarr } = this.keyLoader.getKeys();
    if (!prowlarr && typeof this.keyLoader.ensureKeys === 'function') {
      ({ prowlarr } = await this.keyLoader.ensureKeys());
    }
    if (!prowlarr) throw new Error('Prowlarr API key unavailable');
    await arrRequest(`${this.urls.prowlarr}/api/v1/command`, prowlarr, {
      method: 'POST',
      service: 'Prowlarr',
      body: { name: 'ApplicationIndexerSync' },
      timeoutMs: SYNC_TIMEOUT_MS,
    });
  }
}
