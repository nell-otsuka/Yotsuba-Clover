import type {
  AniListEntry,
  AniListHistoryOverview,
  AniListMatchQuery,
  AniListMatchResponse,
  AniListMedia,
  AniListScoreFormat,
  AniListStatus,
} from '../api/anilistApi';
import type { EpisodeItem, MediaItem } from '../types';
import { isExtraSpecial, shownNumber } from './format';
import type { SeasonGroup } from './seasons';

/** The seasons before one, or none when it is not sure that every episode of them is there. */
function seasonsBefore(groups: SeasonGroup[], season: number): AniListMatchQuery['before'] {
  const before = groups
    .filter(({ seasonNum }) => seasonNum > 0 && seasonNum < season)
    .sort((a, b) => a.seasonNum - b.seasonNum);
  const isWhole = before.every(({ seasonNum, episodes }, i) => {
    const numbers = episodes.map((e) => e.number);
    return (
      seasonNum === i + 1 && Math.max(...numbers) - Math.min(...numbers) + 1 === episodes.length
    );
  });
  if (!isWhole || before.length !== season - 1) return [];
  return before.map(({ episodes }) => ({ airDate: episodes[0].airDate, count: episodes.length }));
}

/** Whether an episode has a number on AniList. Beside an entry, a card can show specials that have none. */
export function isOnAniList(item: MediaItem, episode: EpisodeItem | null | undefined): boolean {
  if (!episode || episode.unnumbered) return false;
  return !(item.entryId && isExtraSpecial(item, episode.season ?? 1, episode.number));
}

/** A card is one entry, whatever season its files are in. */
function buildCardQuery(item: MediaItem, seasonNum: number, episode: number): AniListMatchQuery {
  const isMovie = item.format === 'anime-movie';
  return {
    key: `al-${item.entryId}:1`,
    title: item.title,
    originalTitle: item.originalTitle,
    year: Number(item.year) || undefined,
    isMovie,
    season: 1,
    episode: isMovie ? 1 : shownNumber(item, episode, seasonNum),
  };
}

/** The year a season began, or one of the specials. */
function readYear(item: MediaItem, season: number, episode: number, group?: SeasonGroup) {
  const special = season === 0 ? group?.episodes.find((e) => e.number === episode) : undefined;
  const year = special?.airDate.slice(0, 4) || group?.year || (season === 1 ? item.year : '');
  return Number(year) || undefined;
}

/** What the server needs to find the AniList entry of an episode. Movies count as season 1. */
export function buildAniListQuery(
  item: MediaItem,
  seasonGroups: SeasonGroup[],
  seasonNum: number,
  episode: number
): AniListMatchQuery {
  const isMovie = item.format === 'anime-movie';
  if (item.entryId) return buildCardQuery(item, seasonNum, episode);
  const season = isMovie ? 1 : seasonNum;
  const group = seasonGroups.find((g) => g.seasonNum === season);
  const legacyKey = `${item.id}:${season}`;
  const specials = season === 0 ? group?.episodes : undefined;
  const isKnown = item.tmdbId > 0;
  return {
    key: isKnown ? `tmdb-${isMovie ? 'movie' : 'tv'}-${item.tmdbId}:${season}` : legacyKey,
    legacyKey: isKnown ? legacyKey : undefined,
    title: item.title,
    originalTitle: item.originalTitle,
    year: readYear(item, season, episode, group),
    isMovie,
    season,
    episode: isMovie ? 1 : episode,
    firstEpisode: group?.episodes[0]?.number,
    ...(!isMovie && !specials && group
      ? {
          episodes: group.episodes.map(({ number, airDate }) => ({ number, airDate })),
          before: seasonsBefore(seasonGroups, season),
        }
      : {}),
    ...(specials
      ? { specials: specials.map(({ number, airDate, title }) => ({ number, airDate, title })) }
      : {}),
  };
}

export const STATUS_LABELS: Record<AniListStatus, string> = {
  CURRENT: 'Watching',
  PLANNING: 'Planning',
  COMPLETED: 'Completed',
  DROPPED: 'Dropped',
  PAUSED: 'Paused',
  REPEATING: 'Rewatching',
};

/** The order they are offered in. */
export const LIST_STATUSES: AniListStatus[] = [
  'CURRENT',
  'PLANNING',
  'COMPLETED',
  'PAUSED',
  'DROPPED',
  'REPEATING',
];

const FORMAT_LABELS: Record<string, string> = {
  TV: 'TV',
  TV_SHORT: 'TV Short',
  MOVIE: 'Movie',
  ONA: 'ONA',
  OVA: 'OVA',
  SPECIAL: 'Special',
  MUSIC: 'Music',
};

export function aniListTitle(media: AniListMedia): string {
  return media.title.english || media.title.romaji || media.title.native || `AniList ${media.id}`;
}

/** A movie, or anything else that has no episodes to count. */
function isOneOff(media: AniListMedia | null | undefined, isMovie = false): boolean {
  return isMovie || media?.format === 'MOVIE' || media?.episodes === 1;
}

/** TV, 2011 and 12 Episodes, with only what is known. */
export function aniListDetails(media: AniListMedia) {
  return [
    media.format ? FORMAT_LABELS[media.format] || media.format : null,
    media.year,
    media.episodes && !isOneOff(media) ? `${media.episodes} Episodes` : null,
  ].filter(Boolean);
}

/** `Watching 4 / 12`, `Completed` for a movie, or `Not on Your List` */
export function aniListEntryLabel(match: AniListMatchResponse, isMovie: boolean): string {
  if (!match.entry) return 'Not on Your List';
  if (isOneOff(match.media, isMovie)) return STATUS_LABELS[match.entry.status];
  const total = match.media?.episodes;
  const progress = total ? `${match.entry.progress} / ${total}` : `Episode ${match.entry.progress}`;
  return `${STATUS_LABELS[match.entry.status]} ${progress}`;
}

/** The same for a page about the title, where every state needs a word. */
export function aniListShortLabel(match: AniListMatchResponse, isMovie: boolean): string {
  if (match.state === 'ignored') return 'Not Synced';
  if (match.state === 'unsure') return 'Confirm Entry';
  if (match.state === 'none') return 'No Entry Found';
  return aniListEntryLabel(match, isMovie);
}

/** Every way to give a score, from the lowest to the highest. */
export const SCORES: Record<AniListScoreFormat, { max: number; step: number; names?: string[] }> = {
  POINT_100: { max: 100, step: 1 },
  POINT_10_DECIMAL: { max: 10, step: 0.1 },
  POINT_10: { max: 10, step: 1 },
  POINT_5: { max: 5, step: 1 },
  POINT_3: { max: 3, step: 1, names: ['Bad', 'Okay', 'Good'] },
};

/** Seen to the end, which counts a rewatch. */
function complete(entry: AniListEntry | null, progress: number): AniListEntry {
  return {
    ...entry,
    status: 'COMPLETED',
    progress,
    ...(entry?.status === 'REPEATING' ? { repeat: (entry.repeat ?? 0) + 1 } : {}),
  };
}

/** `1st`, `2nd`, `11th` */
export function ordinal(n: number): string {
  const isTeen = n % 100 > 10 && n % 100 < 14;
  return `${n}${(!isTeen && ['th', 'st', 'nd', 'rd'][n % 10]) || 'th'}`;
}

/** An entry with another status, and the progress that goes with it. */
export function withStatus(
  entry: AniListEntry | null,
  status: AniListStatus,
  total: number | null
): AniListEntry {
  const progress = entry?.progress ?? 0;
  if (status === 'COMPLETED') return complete(entry, total ?? progress);
  // Nothing is left to watch at the end, so it starts over
  const isAtEnd = entry?.status === 'COMPLETED' || (total !== null && progress >= total);
  const startsOver = isAtEnd && ['CURRENT', 'PLANNING', 'REPEATING'].includes(status);
  return { ...entry, status, progress: startsOver ? 0 : progress };
}

/** An entry with another progress, and the status that goes with it. */
export function withProgress(
  entry: AniListEntry | null,
  progress: number,
  total: number | null
): AniListEntry {
  if (total && progress >= total && entry?.status !== 'COMPLETED') return complete(entry, total);
  const isOver = !entry || entry.status === 'COMPLETED' || entry.status === 'PLANNING';
  return {
    ...entry,
    status: isOver && progress > 0 ? 'CURRENT' : (entry?.status ?? 'PLANNING'),
    progress,
  };
}

/** What saving the current episode will do, in a few words. */
export function aniListPlanLabel(match: AniListMatchResponse, isMovie: boolean): string {
  const plan = match.plan;
  if (!plan) {
    return match.entry?.status === 'COMPLETED'
      ? 'Already completed, nothing will change'
      : 'Already up to date, nothing will change';
  }
  if (isOneOff(match.media, isMovie) || (plan.status === 'COMPLETED' && plan.progress === undefined)) {
    return 'Will be marked Completed';
  }
  const episode = plan.progress !== undefined ? `Episode ${plan.progress} will be saved` : '';
  return plan.status && plan.status !== match.entry?.status
    ? `${episode} and the show set to ${STATUS_LABELS[plan.status]}`
    : episode;
}

export function countOf(n: number, one: string): string {
  return `${n} ${one}${n === 1 ? '' : 's'}`;
}

/** What the switch does for this person, in numbers as soon as they are known. */
export function describeHistory(overview: AniListHistoryOverview | null, isOn: boolean): string {
  if (isOn && overview?.marked) return `${countOf(overview.marked, 'episode')} marked as watched`;
  if (!isOn && overview?.waiting.episodes) {
    const { episodes, titles } = overview.waiting;
    return `Marks ${countOf(episodes, 'episode')} of ${countOf(titles, 'title')} as watched`;
  }
  return 'Marks what you have already watched';
}
