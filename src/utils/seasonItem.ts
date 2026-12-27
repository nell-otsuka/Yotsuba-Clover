import { EpisodeItem, MediaItem } from '../types';
import { localTodayIso } from './format';
import { isMissing, listAnnounced, SeasonGroup, sumSize } from './seasons';

type WatchFields = Pick<
  MediaItem,
  | 'watched'
  | 'resumeMinutes'
  | 'resumeRuntimeMin'
  | 'resumeSeason'
  | 'resumeEpisode'
  | 'nextMissing'
>;

const goOnAt = ({ number, durationMin, progressPct }: EpisodeItem, season: number) => ({
  resumeSeason: season,
  resumeEpisode: number,
  ...(progressPct && durationMin > 0
    ? {
        resumeMinutes: Math.max(1, Math.round((durationMin * progressPct) / 100)),
        resumeRuntimeMin: durationMin,
      }
    : {}),
});

/** Where one season goes on, whatever the rest of the title does. */
function watchFieldsOf(item: MediaItem, group: SeasonGroup, today: string): WatchFields {
  const { seasonNum: season, episodes } = group;
  if (item.resumeEpisode !== undefined && (item.resumeSeason ?? 1) === season) {
    const { resumeMinutes, resumeRuntimeMin, resumeEpisode } = item;
    return { resumeSeason: season, resumeEpisode, resumeMinutes, resumeRuntimeMin };
  }
  const isLeft = (e: EpisodeItem) => e.downloaded && !e.watched;
  const started = episodes.find((e) => isLeft(e) && e.progressPct);
  if (started) return goOnAt(started, season);

  const after = episodes.slice(episodes.map((e) => e.watched).lastIndexOf(true) + 1);
  // Nobody waits for a special, or for a season that was not started
  const waits = season > 0 && after.length > 0 && after.length < episodes.length;
  if (waits && isMissing(after[0], today) && !listAnnounced(item).has(after[0])) {
    return { nextMissing: { season, episode: after[0].number } };
  }
  const next = after.find(isLeft) ?? episodes.find(isLeft);
  if (next) return goOnAt(next, season);
  // A rewatch is for seasons, so specials just start over
  const first = season === 0 && episodes.find((e) => e.downloaded);
  if (first) return goOnAt({ ...first, progressPct: undefined }, season);
  return { watched: group.downloadedCount > 0 };
}

/** Blank when nobody knows. */
function releaseStatusOf(
  item: MediaItem,
  { seasonNum, episodes }: SeasonGroup,
  today: string
): string {
  const announced = listAnnounced(item);
  const isComing = (e: EpisodeItem) =>
    !e.downloaded && (announced.has(e) || e.airDate.slice(0, 10) > today);
  if (episodes.every(isComing)) return 'Upcoming';
  const undated = episodes.filter((e) => !e.downloaded && !e.airDate);
  const isLast = !item.episodes?.some((e) => (e.season ?? 1) > seasonNum);
  const isOver = /ended|finished|released|cancel/i.test(item.releaseStatus);
  if (undated.length > 0 && seasonNum > 0 && isLast && !isOver) {
    return undated.length === episodes.length ? '' : 'Releasing';
  }
  return episodes.some(isComing) ? 'Releasing' : 'Finished';
}

/** One season in the form of a title, so everything shown about it means only this season. */
export function toSeasonItem(
  item: MediaItem,
  group: SeasonGroup,
  today = localTodayIso()
): MediaItem {
  const { seasonNum: season, episodes } = group;
  const info = item.seasons?.find((s) => s.number === season);
  const startedAt = episodes
    .map((e) => e.airDate)
    .filter(Boolean)
    .sort()[0];
  return {
    ...item,
    poster: info?.poster || item.poster,
    overview: info?.overview || item.overview,
    releaseDate: startedAt,
    year: group.year,
    releaseStatus: releaseStatusOf(item, group, today),
    seasonsCount: 1,
    episodesCount: group.total,
    sizeGB: sumSize(episodes),
    artworkBytes: undefined,
    downloads: item.downloads?.filter(
      (d) => d.season === season || d.alsoSeasons?.includes(season)
    ),
    watched: undefined,
    resumeMinutes: undefined,
    resumeRuntimeMin: undefined,
    resumeSeason: undefined,
    resumeEpisode: undefined,
    nextMissing: undefined,
    rewatch: item.rewatch?.seasons.includes(season) ? item.rewatch : undefined,
    ...watchFieldsOf(item, group, today),
  };
}
