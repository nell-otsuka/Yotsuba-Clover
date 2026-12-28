import type { CategoryTab } from '../types.js';
import { TMDB_GENRES } from './seerrTypes.js';
import type {
  DiscoverMediaDto,
  DiscoverSortMode,
  DiscoverStatusFilter,
  SearchFilters,
  SeerrResultDto,
  SortDirection,
  TmdbDetailDto,
  TmdbDetailEpisodeDto,
} from './seerrTypes.js';

/** Shows of a season often start a few days before its quarter, like in the app. */
const EARLY_START_DAYS = 10;
const SEASON_NAMES = ['winter', 'spring', 'summer', 'fall'];
/** With fewer votes, one person can make a title the best or the worst of all. */
const MIN_RATING_VOTES = 10;

export function defaultDiscoverSortDir(
  sort: DiscoverSortMode,
  status: DiscoverStatusFilter
): SortDirection {
  return sort === 'newest' && status === 'upcoming' ? 'asc' : 'desc';
}

export function shiftIsoDays(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

/** The first and last day of a year or one of its seasons, or undefined for anything else. */
export function seasonRange(season: string | undefined): { from: string; to: string } | undefined {
  const [, year, name] = /^((?:19|20)\d{2})(?:-(winter|spring|summer|fall))?$/.exec(season ?? '') ?? [];
  if (!year) return undefined;
  if (!name) return { from: `${year}-01-01`, to: `${year}-12-31` };
  const start = SEASON_NAMES.indexOf(name) * 3;
  const isoDay = (month: number, day: number) =>
    new Date(Date.UTC(Number(year), month, day)).toISOString().slice(0, 10);
  return { from: isoDay(start, 1 - EARLY_START_DAYS), to: isoDay(start + 3, -EARLY_START_DAYS) };
}

export function readRating(raw: { voteAverage?: number; voteCount?: number }) {
  const ratingVotes = raw.voteCount ?? 0;
  const rating = ratingVotes < MIN_RATING_VOTES ? 0 : (raw.voteAverage ?? 0);
  return { rating: Number(rating.toFixed(1)), ratingVotes };
}

/** The seasons that have started, counted whole. Before the first one starts, all of them count. */
export function countReleased(
  episodes: Pick<TmdbDetailEpisodeDto, 'season' | 'airDate'>[],
  today = new Date().toISOString().slice(0, 10)
): Pick<TmdbDetailDto, 'seasonsCount' | 'episodesCount' | 'latestSeason'> {
  const started = new Set(
    episodes.filter((e) => e.airDate && e.airDate <= today).map((e) => e.season)
  );
  const counted = started.size > 0 ? episodes.filter((e) => started.has(e.season)) : episodes;
  if (counted.length === 0) return {};
  const latest = Math.max(...started);
  const startedAt = episodes
    .filter((e) => e.season === latest && e.airDate)
    .map((e) => e.airDate)
    .sort()[0];
  return {
    seasonsCount: new Set(counted.map((e) => e.season)).size,
    episodesCount: counted.length,
    ...(startedAt ? { latestSeason: { number: latest, startedAt } } : {}),
  };
}

/** The length of a usual episode, so a long first one does not stand for all of them. */
export function usualRuntime(episodes: { durationMin: number }[]): number | undefined {
  const known = episodes.map((e) => e.durationMin).filter((min) => min > 0);
  return known.sort((a, b) => a - b)[Math.floor(known.length / 2)];
}

export function normalizeTmdbImage(
  raw: string | null | undefined,
  size: 'w185' | 'w500' | 'w780' | 'w1280' | 'original'
): string {
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) {
    return raw.replace(/\/t\/p\/original\/+/i, `/t/p/${size}/`);
  }
  const clean = raw.startsWith('/') ? raw : `/${raw}`;
  return `https://image.tmdb.org/t/p/${size}${clean}`;
}

export function resolveReleaseStatus(
  rawStatus: string | undefined,
  releaseDate: string | undefined,
  mediaType: 'movie' | 'tv',
  todayIso = new Date().toISOString().slice(0, 10)
): string {
  const s = typeof rawStatus === 'string' ? rawStatus.trim() : '';
  if (/cancell?ed/i.test(s)) return 'Canceled';

  const date = typeof releaseDate === 'string' ? releaseDate.trim().slice(0, 10) : '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(date) && date > todayIso) {
    return 'Upcoming';
  }
  if (/rumored|planned|in production|post production|unreleased/i.test(s)) return 'Upcoming';
  if (/returning series|continuing/i.test(s)) return 'Releasing';
  if (/ended/i.test(s)) return 'Finished';
  if (/released/i.test(s)) return 'Released';
  if (s) return s;
  return mediaType === 'movie' ? 'Released' : '';
}

export function isSeerrItemAnime(item: {
  genreIds?: number[];
  originalLanguage?: string;
  originCountry?: string[];
}): boolean {
  const isAnimation = Boolean(item.genreIds?.includes(16));
  const isJapanese =
    item.originalLanguage === 'ja' || Boolean(item.originCountry?.includes('JP'));
  return isAnimation && isJapanese;
}

export function resolveCategoryAndFormat(
  mediaType: 'movie' | 'tv',
  item: { genreIds?: number[]; originalLanguage?: string; originCountry?: string[] }
): { category: CategoryTab; format: DiscoverMediaDto['format'] } {
  const anime = isSeerrItemAnime(item);
  if (anime) {
    return {
      category: 'anime',
      format: mediaType === 'movie' ? 'anime-movie' : 'anime-series',
    };
  }
  return mediaType === 'movie'
    ? { category: 'movies', format: 'movie' }
    : { category: 'tv', format: 'tv' };
}

/** TMDB cannot filter a search, so its results are filtered here. */
export function matchesSearchFilters(
  { genres, releaseDate, format, releaseStatus }: DiscoverMediaDto,
  { genre, status = 'all', season }: SearchFilters,
  today = new Date().toISOString().slice(0, 10)
): boolean {
  if (genre && genre !== 'All' && !genres.includes(genre)) return false;
  const range = seasonRange(season);
  if (range && !(releaseDate >= range.from && releaseDate <= range.to)) return false;
  if (status === 'all') return true;
  if (status === 'upcoming') return releaseDate ? releaseDate > today : releaseStatus === 'Upcoming';
  if (!releaseDate || releaseDate > today) return false;
  if (format !== 'movie') return releaseStatus === (status === 'releasing' ? 'Releasing' : 'Finished');
  return status === 'finished' || releaseDate >= shiftIsoDays(today, -45);
}

export function mapSeerrItem(
  raw: SeerrResultDto,
  fallbackType: 'movie' | 'tv',
  statusHint?: string
): DiscoverMediaDto | null {
  if (raw.mediaType === 'person') return null;
  const mediaType = raw.mediaType || fallbackType;
  const { category, format } = resolveCategoryAndFormat(mediaType, raw);
  const releaseDate = (raw.releaseDate || raw.firstAirDate || '').trim().slice(0, 10);
  const poster = raw.posterPath ? `https://image.tmdb.org/t/p/w500${raw.posterPath}` : '';
  const backdrop = raw.backdropPath ? `https://image.tmdb.org/t/p/w1280${raw.backdropPath}` : poster;
  const genres = (raw.genreIds || [])
    .map((id) => TMDB_GENRES[id])
    .filter((g): g is string => Boolean(g));

  return {
    id: `tmdb-${mediaType}-${raw.id}`,
    tmdbId: raw.id,
    category,
    format,
    title: raw.title || raw.name || 'Untitled',
    originalTitle: raw.originalTitle || raw.originalName,
    year: releaseDate.slice(0, 4),
    releaseDate,
    ...readRating(raw),
    poster,
    backdrop,
    overview: raw.overview || '',
    genres,
    runtimeMin: 0,
    releaseStatus: resolveReleaseStatus(statusHint, releaseDate, mediaType),
    studio: '',
    libraryStatus: 'discover',
    inWatchlist: false,
    cast: [],
  };
}
