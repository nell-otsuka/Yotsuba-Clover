import type { EpisodeItem, MediaItem } from '../types';
import { isInShownSeason } from './downloads';
import { localTodayIso, shownSeason } from './format';
import { isMissing, isOptionalRecap, listAnnounced, SeasonGroup, sumSize } from './seasons';

type WatchFields = Pick<
  MediaItem,
  | 'watched'
  | 'resumeMinutes'
  | 'resumeRuntimeMin'
  | 'resumeSeason'
  | 'resumeEpisode'
  | 'nextMissing'
>;

const goOnAt = ({ season = 1, number, durationMin, progressPct }: EpisodeItem) => ({
  resumeSeason: season,
  resumeEpisode: number,
  ...(progressPct && durationMin > 0
    ? {
        resumeMinutes: Math.max(1, Math.round((durationMin * progressPct) / 100)),
        resumeRuntimeMin: durationMin,
      }
    : {}),
});

function resumeFieldsForSeason(item: MediaItem, season: number): WatchFields | null {
  if (
    item.resumeEpisode === undefined ||
    shownSeason(item, item.resumeSeason ?? 1, item.resumeEpisode) !== season
  ) {
    return null;
  }
  const { resumeMinutes, resumeRuntimeMin, resumeSeason = 1, resumeEpisode } = item;
  return { resumeSeason, resumeEpisode, resumeMinutes, resumeRuntimeMin };
}

function missingNextFields(
  item: MediaItem,
  episodes: EpisodeItem[],
  after: EpisodeItem[],
  season: number,
  today: string
): WatchFields | null {
  // Nobody waits for a special, an optional in-season recap, or a season that was not started
  const waits = season > 0 && after.length > 0 && after.length < episodes.length;
  if (!waits) return null;
  const nextRequired = after.find((e) => !isOptionalRecap(e));
  if (!nextRequired || !isMissing(nextRequired, today) || listAnnounced(item).has(nextRequired)) {
    return null;
  }
  return { nextMissing: { season: nextRequired.season ?? 1, episode: nextRequired.number } };
}

/** Where one season goes on, whatever the rest of the title does. */
function watchFieldsOf(item: MediaItem, group: SeasonGroup, today: string): WatchFields {
  const { seasonNum: season, episodes } = group;
  const resumed = resumeFieldsForSeason(item, season);
  if (resumed) return resumed;

  const isLeft = (e: EpisodeItem) => e.downloaded && !e.watched;
  const started = episodes.find((e) => isLeft(e) && e.progressPct);
  if (started) return goOnAt(started);

  const after = episodes.slice(episodes.map((e) => e.watched).lastIndexOf(true) + 1);
  const missing = missingNextFields(item, episodes, after, season, today);
  if (missing) return missing;

  const next = after.find(isLeft) ?? episodes.find(isLeft);
  if (next) return goOnAt(next);
  // A rewatch is for seasons, so specials just start over
  const first = season === 0 && episodes.find((e) => e.downloaded);
  if (first) return goOnAt({ ...first, progressPct: undefined });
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
  const isLast = !item.episodes?.some((e) => shownSeason(item, e.season ?? 1, e.number) > seasonNum);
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
  // A run that is divided elsewhere has the picture and the text of its title
  const info = item.joined?.[season] ? undefined : item.seasons?.find((s) => s.number === season);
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
    downloads: item.downloads?.filter((d) => isInShownSeason(item, d, season)),
    watched: undefined,
    resumeMinutes: undefined,
    resumeRuntimeMin: undefined,
    resumeSeason: undefined,
    resumeEpisode: undefined,
    nextMissing: undefined,
    rewatch: item.rewatch?.seasons.some((s) => shownSeason(item, s) === season) ? item.rewatch : undefined,
    ...watchFieldsOf(item, group, today),
  };
}
