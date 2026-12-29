import { mapLimit } from '../../utils/mapLimit.js';
import type { AnimeFollower } from '../animeFollower.js';
import { isMovieFormat } from '../arrRequest.js';
import type { ArrEpisode, ArrTitles, DownloadTarget } from './arrTitles.js';
import type { LibraryImporter } from './libraryImporter.js';
import { hasAired } from './releaseReader.js';

const SERIES_AT_ONCE = 4;

interface OwnMovie {
  id: number;
  tmdbId?: number;
  monitored: boolean;
  hasFile?: boolean;
}

interface OwnSeries {
  id: number;
  tvdbId?: number;
  tmdbId?: number;
  monitored: boolean;
  /** `all` when seasons that are listed later are downloaded too. */
  monitorNewItems?: string;
  status?: string;
  seasons: { seasonNumber: number; monitored: boolean }[];
}

interface UpcomingDownloadsDeps {
  titles: Pick<ArrTitles, 'sources' | 'request' | 'getEpisodes' | 'findExisting' | 'addMovie' | 'findOrAddSeries'>;
  importer: Pick<LibraryImporter, 'followUpcoming' | 'runForSeries'>;
  follower: Pick<AnimeFollower, 'listFollowed' | 'listWaiting' | 'want' | 'stopWaiting'>;
}

/** Titles whose next releases Sonarr and Radarr download by themselves. They know it, so it is read from them. */
export class UpcomingDownloads {
  constructor(private readonly deps: UpcomingDownloadsDeps) {}

  /** The ids the app uses: `al-1`, `tmdb-tv-1` and `tmdb-movie-1`. */
  async list(): Promise<string[]> {
    const { titles, follower } = this.deps;
    const [movies, series] = await Promise.all([
      titles.sources.includes('radarr') ? titles.request<OwnMovie[]>('radarr', 'movie') : [],
      titles.sources.includes('sonarr') ? titles.request<OwnSeries[]>('sonarr', 'series') : [],
    ]);
    const ids = new Set(follower.listFollowed().map((id) => `al-${id}`));
    for (const { tmdbId, monitored, hasFile } of movies) {
      if (tmdbId && monitored && !hasFile) ids.add(`tmdb-movie-${tmdbId}`);
    }
    const running = series.filter(({ monitored, status }) => monitored && status !== 'ended');
    await mapLimit(running, SERIES_AT_ONCE, async (own) => {
      const { isWaiting, entries } = await follower.listWaiting(own);
      if (own.tmdbId && (isWaiting || own.monitorNewItems === 'all')) ids.add(`tmdb-tv-${own.tmdbId}`);
      for (const id of entries) ids.add(`al-${id}`);
    });
    return [...ids];
  }

  async change(target: DownloadTarget, isOn: boolean): Promise<void> {
    if (isMovieFormat(target.format)) return this.changeMovie(target, isOn);
    const { titles, follower, importer } = this.deps;
    const seriesId = isOn
      ? await titles.findOrAddSeries(target)
      : (await titles.findExisting('sonarr', target.tmdbId))?.id;
    if (!seriesId) return;
    const { entryId } = target;
    if (entryId) {
      return importer.runForSeries(seriesId, () =>
        isOn ? follower.want(seriesId, entryId) : follower.stopWaiting(seriesId, entryId)
      );
    }
    if (isOn) return this.followShow(seriesId);
    return importer.runForSeries(seriesId, () => this.leaveShow(seriesId));
  }

  private async changeMovie(target: DownloadTarget, isOn: boolean): Promise<void> {
    const { titles } = this.deps;
    const id = isOn ? await titles.addMovie(target) : (await titles.findExisting('radarr', target.tmdbId))?.id;
    if (!id) return;
    const movie = await titles.request<OwnMovie>('radarr', `movie/${id}`);
    await titles.request('radarr', `movie/${id}`, { method: 'PUT', body: { ...movie, monitored: isOn } });
  }

  /** The episodes that are still to come, and every season that is listed later. */
  private async followShow(seriesId: number): Promise<void> {
    const { titles, importer } = this.deps;
    const episodes = await titles.getEpisodes(seriesId);
    for (const season of listComing(episodes)) await importer.followUpcoming(seriesId, season);
    await importer.runForSeries(seriesId, () =>
      this.save(seriesId, (series) => ({ ...series, monitored: true, monitorNewItems: 'all' }))
    );
  }

  private async leaveShow(seriesId: number): Promise<void> {
    const { titles, follower } = this.deps;
    const episodes = await titles.getEpisodes(seriesId);
    const coming = new Set(listComing(episodes));
    const known = new Set(episodes.map(({ seasonNumber }) => seasonNumber));
    const isLeft = (season: number) => coming.has(season) || !known.has(season);
    await this.save(seriesId, (series) => ({
      ...series,
      monitorNewItems: 'none',
      seasons: series.seasons.map((s) => (isLeft(s.seasonNumber) ? { ...s, monitored: false } : s)),
    }));
    await follower.stopWaiting(seriesId);
    // Sonarr turns every episode off together with its season, also those it still looks for
    const older = episodes.filter((ep) => coming.has(ep.seasonNumber) && ep.monitored && hasAired(ep));
    if (older.length === 0) return;
    await titles.request('sonarr', 'episode/monitor', {
      method: 'PUT',
      body: { episodeIds: older.map(({ id }) => id), monitored: true },
    });
  }

  private async save(seriesId: number, edit: (series: OwnSeries) => OwnSeries): Promise<void> {
    const { titles } = this.deps;
    const series = await titles.request<OwnSeries>('sonarr', `series/${seriesId}`);
    await titles.request('sonarr', `series/${seriesId}`, { method: 'PUT', body: edit(series) });
  }
}

/** The seasons that still get episodes. */
const listComing = (episodes: ArrEpisode[]) => [
  ...new Set(episodes.filter((ep) => !hasAired(ep)).map(({ seasonNumber }) => seasonNumber)),
];
