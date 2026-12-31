import { mapLimit } from '../../utils/mapLimit.js';
import type { AnimeFollower } from '../animeFollower.js';
import { isMovieFormat } from '../arrRequest.js';
import type { ArrEpisode, ArrTitles, DownloadTarget } from './arrTitles.js';
import { waitUntilLoaded } from './arrLoading.js';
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
  nextAiring?: string;
  seasons: { seasonNumber: number; monitored: boolean }[];
}

interface UpcomingDownloadsDeps {
  titles: Pick<ArrTitles, 'sources' | 'request' | 'getEpisodes' | 'findExisting' | 'addMovie' | 'findOrAddSeries' | 'listSeries'>;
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
      titles.sources.includes('sonarr') ? titles.listSeries<OwnSeries>() : [],
    ]);
    // One that is off in Sonarr downloads nothing, whatever is followed
    const isOn = new Set(series.flatMap(({ monitored, tvdbId }) => (monitored && tvdbId ? [tvdbId] : [])));
    const ids = new Set(follower.listFollowed((tvdbId) => isOn.has(tvdbId)).map((id) => `al-${id}`));
    for (const { tmdbId, monitored, hasFile } of movies) {
      if (tmdbId && monitored && !hasFile) ids.add(`tmdb-movie-${tmdbId}`);
    }
    // TheTVDB calls some that still air ended
    const running = series.filter(
      ({ monitored, status, nextAiring, tvdbId }) =>
        monitored && (status !== 'ended' || nextAiring || follower.listFollowed((id) => id === tvdbId).length > 0)
    );
    await mapLimit(running, SERIES_AT_ONCE, async (own) => {
      const { isWaiting, entries } = await follower.listWaiting(own);
      // The next season of a followed anime may not be listed yet
      const isFollowed = follower.listFollowed((tvdbId) => tvdbId === own.tvdbId).length > 0;
      if (own.tmdbId && (isWaiting || isFollowed || (own.status !== 'ended' && own.monitorNewItems === 'all'))) ids.add(`tmdb-tv-${own.tmdbId}`);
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
    await waitUntilLoaded((...args) => titles.request(...args), 'sonarr', seriesId, false);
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
    const existing = await titles.findExisting('radarr', target.tmdbId);
    const id = existing?.id ?? (isOn ? await titles.addMovie(target) : undefined);
    if (!id) return;
    await waitUntilLoaded((...args) => titles.request(...args), 'radarr', id, !existing);
    const movie = await titles.request<OwnMovie>('radarr', `movie/${id}`);
    await titles.request('radarr', `movie/${id}`, { method: 'PUT', body: { ...movie, monitored: isOn } });
  }

  /** The episodes that are still to come, and every season that is listed later. */
  private async followShow(seriesId: number): Promise<void> {
    const { titles, importer } = this.deps;
    const episodes = await titles.getEpisodes(seriesId);
    const coming = listComing(episodes);
    for (const season of coming) await importer.followUpcoming(seriesId, season);
    // Those that were turned off in Sonarr before are wanted again now
    const wanted = episodes.filter((ep) => coming.includes(ep.seasonNumber) && !hasAired(ep));
    await this.setMonitored(wanted, true);
    const latest = findLatest(episodes);
    // Its next episode may not be listed yet
    const isFollowed = latest === 0 || coming.includes(latest) || (await importer.followUpcoming(seriesId, latest));
    const isTaken = (season: number) => !isFollowed && season === latest;
    await importer.runForSeries(seriesId, async () => {
      await this.save(seriesId, (series) => ({
        ...series,
        monitored: true,
        monitorNewItems: 'all',
        seasons: series.seasons.map((s) => (isTaken(s.seasonNumber) ? { ...s, monitored: true } : s)),
      }));
      // Sonarr turns every episode on together with its season
      await this.setMonitored(episodes.filter((ep) => isTaken(ep.seasonNumber) && !ep.monitored), false);
      await this.setMonitored(episodes.filter(isComingSpecial), true);
    });
  }

  private async leaveShow(seriesId: number): Promise<void> {
    const { titles, follower } = this.deps;
    const episodes = await titles.getEpisodes(seriesId);
    const coming = new Set(listComing(episodes));
    await this.setMonitored(episodes.filter((ep) => isComingSpecial(ep) && ep.monitored), false);
    const known = new Set(episodes.map(({ seasonNumber }) => seasonNumber));
    const latest = findLatest(episodes);
    const isLeft = (season: number) => coming.has(season) || season === latest || !known.has(season);
    await this.save(seriesId, (series) => ({
      ...series,
      monitorNewItems: 'none',
      seasons: series.seasons.map((s) => (isLeft(s.seasonNumber) ? { ...s, monitored: false } : s)),
    }));
    await follower.stopWaiting(seriesId);
    // Sonarr turns every episode off together with its season, also those it still looks for
    await this.setMonitored(episodes.filter((ep) => isLeft(ep.seasonNumber) && ep.monitored && hasAired(ep)), true);
  }

  private async setMonitored(episodes: ArrEpisode[], monitored: boolean): Promise<void> {
    if (episodes.length === 0) return;
    const body = { episodeIds: episodes.map(({ id }) => id), monitored };
    await this.deps.titles.request('sonarr', 'episode/monitor', { method: 'PUT', body });
  }

  private async save(seriesId: number, edit: (series: OwnSeries) => OwnSeries): Promise<void> {
    const { titles } = this.deps;
    const series = await titles.request<OwnSeries>('sonarr', `series/${seriesId}`);
    await titles.request('sonarr', `series/${seriesId}`, { method: 'PUT', body: edit(series) });
  }
}

const findLatest = (episodes: ArrEpisode[]) => Math.max(0, ...episodes.map(({ seasonNumber }) => seasonNumber));

/** One by one, since most specials without a day are old extras. */
const isComingSpecial = (ep: ArrEpisode) => ep.seasonNumber === 0 && Boolean(ep.airDateUtc) && !hasAired(ep);

/** The seasons that still get episodes. */
const listComing = (episodes: ArrEpisode[]) => [
  ...new Set(episodes.filter((ep) => ep.seasonNumber > 0 && !hasAired(ep)).map(({ seasonNumber }) => seasonNumber)),
];
