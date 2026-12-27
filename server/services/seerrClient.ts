import type { CastMemberDto, CategoryTab } from '../types.js';
import { fetchFrom } from './arrRequest.js';
import { mergeCast } from './castList.js';
import {
  DISCOVER_PAGE_SIZE,
  DiscoverPaginator,
  MAX_UPSTREAM_PAGES,
  UpstreamPage,
} from './discoverPaginator.js';
import type { ServiceKeyLoader } from './serviceKeyLoader.js';
import type { RelatedVideo } from './trailers.js';
import {
  normalizeTitleWords,
  type SpecialKind,
  type SpecialMovieHint,
} from './specialsClassifier.js';
import { Live, readLive } from '../utils/live.js';
import { TitleAnswers } from '../utils/titleAnswers.js';

const MAX_DISCOVER_PAGES = MAX_UPSTREAM_PAGES;

export type DiscoverTab = 'all' | CategoryTab;
export type DiscoverSortMode = 'popular' | 'rating' | 'newest';
export type DiscoverStatusFilter = 'all' | 'upcoming' | 'releasing' | 'finished';
export type SortDirection = 'asc' | 'desc';

export interface DiscoverOptions {
  genre?: string;
  sort?: DiscoverSortMode;
  dir?: SortDirection;
  status?: DiscoverStatusFilter;
  /** `2026` or `2026-spring`. */
  season?: string;
  exclude?: (item: DiscoverMediaDto) => boolean;
}

export function defaultDiscoverSortDir(
  sort: DiscoverSortMode,
  status: DiscoverStatusFilter
): SortDirection {
  return sort === 'newest' && status === 'upcoming' ? 'asc' : 'desc';
}

export interface DiscoverPageDto {
  items: DiscoverMediaDto[];
  page: number;
  totalPages: number;
  genres: string[];
}

const MAX_DETAIL_CACHE = 200;

interface TmdbGenreDef {
  name: string;
  movieId?: number;
  tvId?: number;
  movieFilter?: boolean;
  tvFilter?: boolean;
}

const CANONICAL_GENRES: readonly TmdbGenreDef[] = [
  { name: 'Action', movieId: 28, tvId: 10759, movieFilter: true },
  { name: 'Action & Adventure', tvId: 10759, tvFilter: true },
  { name: 'Adventure', movieId: 12, tvId: 10759, movieFilter: true },
  { name: 'Animation', movieId: 16, tvId: 16, movieFilter: true, tvFilter: true },
  { name: 'Comedy', movieId: 35, tvId: 35, movieFilter: true, tvFilter: true },
  { name: 'Crime', movieId: 80, tvId: 80, movieFilter: true, tvFilter: true },
  { name: 'Documentary', movieId: 99, tvId: 99, movieFilter: true, tvFilter: true },
  { name: 'Drama', movieId: 18, tvId: 18, movieFilter: true, tvFilter: true },
  { name: 'Family', movieId: 10751, tvId: 10751, movieFilter: true, tvFilter: true },
  { name: 'Fantasy', movieId: 14, tvId: 10765, movieFilter: true },
  { name: 'History', movieId: 36, movieFilter: true },
  { name: 'Horror', movieId: 27, movieFilter: true },
  { name: 'Kids', tvId: 10762, tvFilter: true },
  { name: 'Music', movieId: 10402, movieFilter: true },
  { name: 'Mystery', movieId: 9648, tvId: 9648, movieFilter: true, tvFilter: true },
  { name: 'News', tvId: 10763, tvFilter: true },
  { name: 'Reality', tvId: 10764, tvFilter: true },
  { name: 'Romance', movieId: 10749, movieFilter: true },
  { name: 'Sci-Fi', movieId: 878, tvId: 10765, movieFilter: true },
  { name: 'Sci-Fi & Fantasy', tvId: 10765, tvFilter: true },
  { name: 'Soap', tvId: 10766, tvFilter: true },
  { name: 'Talk', tvId: 10767, tvFilter: true },
  { name: 'Thriller', movieId: 53, movieFilter: true },
  { name: 'TV Movie', movieId: 10770, movieFilter: true },
  { name: 'War', movieId: 10752, movieFilter: true },
  { name: 'War & Politics', tvId: 10768, tvFilter: true },
  { name: 'Western', movieId: 37, tvId: 37, movieFilter: true, tvFilter: true },
];

const MOVIE_DISCOVER_GENRES: Record<string, number> = {};
const TV_DISCOVER_GENRES: Record<string, number> = {};
export const TMDB_GENRES: Record<number, string> = {};

for (const def of CANONICAL_GENRES) {
  if (def.movieFilter && def.movieId !== undefined) {
    MOVIE_DISCOVER_GENRES[def.name] = def.movieId;
    TMDB_GENRES[def.movieId] = def.name;
  }
  if (def.tvFilter && def.tvId !== undefined) {
    TV_DISCOVER_GENRES[def.name] = def.tvId;
    TMDB_GENRES[def.tvId] = def.name;
  }
}

function getDiscoverGenres(tab: DiscoverTab): string[] {
  if (tab === 'movies') return Object.keys(MOVIE_DISCOVER_GENRES);
  if (tab === 'tv') return Object.keys(TV_DISCOVER_GENRES);
  return [];
}

function shiftIsoDays(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

/** Shows of a season often start a few days before its quarter, like in the app. */
const EARLY_START_DAYS = 10;
const SEASON_NAMES = ['winter', 'spring', 'summer', 'fall'];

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

function buildDiscoverEndpoint(
  mediaType: 'movie' | 'tv',
  page: number,
  genreIds: number[],
  sort: DiscoverSortMode,
  dir: SortDirection,
  status: DiscoverStatusFilter,
  season: string,
  language?: string,
  todayIso = new Date().toISOString().slice(0, 10)
): string {
  const params = new URLSearchParams({ page: String(page) });
  if (genreIds.length > 0) {
    params.set('genre', genreIds.join(','));
  }
  if (language) {
    params.set('language', language);
  }

  const tomorrow = shiftIsoDays(todayIso, 1);

  if (sort === 'rating') {
    params.set('sortBy', `vote_average.${dir}`);
    if (status !== 'upcoming') {
      params.set('voteCountGte', mediaType === 'movie' ? '200' : '100');
    }
  } else if (sort === 'newest') {
    params.set(
      'sortBy',
      mediaType === 'movie' ? `primary_release_date.${dir}` : `first_air_date.${dir}`
    );
  } else {
    params.set('sortBy', `popularity.${dir}`);
  }

  if (status === 'upcoming') {
    if (mediaType === 'movie') {
      params.set('primaryReleaseDateGte', tomorrow);
    } else {
      params.set('firstAirDateGte', tomorrow);
    }
  } else if (status === 'releasing') {
    if (mediaType === 'movie') {
      params.set('primaryReleaseDateGte', shiftIsoDays(todayIso, -45));
      params.set('primaryReleaseDateLte', todayIso);
    } else {
      params.set('status', '0');
      params.set('firstAirDateLte', todayIso);
    }
  } else if (status === 'finished') {
    if (mediaType === 'movie') {
      params.set('primaryReleaseDateLte', todayIso);
    } else {
      params.set('status', '3|4');
      params.set('firstAirDateLte', todayIso);
    }
  } else if (sort === 'newest' && !season) {
    if (mediaType === 'movie') {
      if (dir === 'asc') params.set('primaryReleaseDateGte', '1900-01-01');
      params.set('primaryReleaseDateLte', todayIso);
    } else {
      if (dir === 'asc') params.set('firstAirDateGte', '1900-01-01');
      params.set('firstAirDateLte', todayIso);
    }
  }

  const range = seasonRange(season);
  if (range) {
    const key = mediaType === 'movie' ? 'primaryReleaseDate' : 'firstAirDate';
    const from = params.get(`${key}Gte`) ?? '';
    const to = params.get(`${key}Lte`) ?? range.to;
    params.set(`${key}Gte`, from > range.from ? from : range.from);
    params.set(`${key}Lte`, to < range.to ? to : range.to);
  }

  const base = mediaType === 'movie' ? '/api/v1/discover/movies' : '/api/v1/discover/tv';
  return `${base}?${params.toString()}`;
}

function interleaveUnique(a: DiscoverMediaDto[], b: DiscoverMediaDto[]): DiscoverMediaDto[] {
  const out: DiscoverMediaDto[] = [];
  const seen = new Set<string>();
  const maxLen = Math.max(a.length, b.length);
  for (let i = 0; i < maxLen; i++) {
    if (i < a.length && !seen.has(a[i].id)) {
      seen.add(a[i].id);
      out.push(a[i]);
    }
    if (i < b.length && !seen.has(b[i].id)) {
      seen.add(b[i].id);
      out.push(b[i]);
    }
  }
  return out;
}

interface SeerrResultDto {
  id: number;
  mediaType?: 'movie' | 'tv' | 'person';
  title?: string;
  name?: string;
  originalTitle?: string;
  originalName?: string;
  originalLanguage?: string;
  originCountry?: string[];
  releaseDate?: string;
  firstAirDate?: string;
  voteAverage?: number;
  voteCount?: number;
  posterPath?: string | null;
  backdropPath?: string | null;
  overview?: string;
  genreIds?: number[];
  mediaInfo?: {
    id?: number;
    status?: number;
    tmdbId?: number;
  };
}

export interface TmdbDetailEpisodeDto {
  number: number;
  season: number;
  title: string;
  overview: string;
  durationMin: number;
  airDate: string;
  still: string;
  downloaded: false;
  watched: false;
  specialKind?: SpecialKind;
  displaySeason?: number;
  afterEpisode?: number;
}

export interface TmdbDetailDto {
  tmdbId: number;
  mediaType: 'movie' | 'tv';
  title: string;
  originalTitle?: string;
  category: CategoryTab;
  format: 'anime-series' | 'anime-movie' | 'movie' | 'tv';
  year: string;
  releaseDate: string;
  rating: number;
  ratingVotes: number;
  overview: string;
  poster: string;
  backdrop: string;
  genres: string[];
  /** The original one, two letters. */
  language?: string;
  releaseStatus: string;
  studio?: string;
  studios?: string[];
  runtimeMin?: number;
  seasonsCount?: number;
  episodesCount?: number;
  /** The season that started last. */
  latestSeason?: { number: number; startedAt: string };
  cast: CastMemberDto[];
  /** What the seasons have of their own, specials included. */
  seasons?: { number: number; poster: string; overview: string }[];
  episodes: TmdbDetailEpisodeDto[];
  /** Set when some seasons could not be loaded, so nothing may be counted from them. */
  incomplete?: true;
}

/** With fewer votes, one person can make a title the best or the worst of all. */
const MIN_RATING_VOTES = 10;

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

function normalizeTmdbImage(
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
  const s = (rawStatus || '').trim();
  if (/cancell?ed/i.test(s)) return 'Canceled';

  const date = (releaseDate || '').trim().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(date) && date > todayIso) {
    return 'Upcoming';
  }

  if (/rumored|planned|in production|post production|unreleased/i.test(s)) {
    return 'Upcoming';
  }
  if (/returning series|continuing/i.test(s)) {
    return 'Releasing';
  }
  if (/ended/i.test(s)) {
    return 'Finished';
  }
  if (/released/i.test(s)) {
    return 'Released';
  }
  if (s) return s;
  return mediaType === 'movie' ? 'Released' : '';
}

export interface DiscoverMediaDto {
  id: string;
  tmdbId: number;
  category: CategoryTab;
  format: 'anime-series' | 'anime-movie' | 'movie' | 'tv';
  title: string;
  originalTitle?: string;
  year: string;
  releaseDate: string;
  rating: number;
  ratingVotes: number;
  poster: string;
  backdrop: string;
  overview: string;
  genres: string[];
  runtimeMin: number;
  releaseStatus: string;
  studio: string;
  libraryStatus: 'discover';
  inWatchlist: false;
  cast: [];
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

type SearchFilters = Pick<DiscoverOptions, 'genre' | 'status' | 'season'> & { tab?: DiscoverTab };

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

function mapSeerrItem(
  raw: SeerrResultDto,
  fallbackType: 'movie' | 'tv',
  statusHint?: string
): DiscoverMediaDto | null {
  if (raw.mediaType === 'person') return null;
  const mediaType = raw.mediaType || fallbackType;
  const anime = isSeerrItemAnime(raw);
  const category: CategoryTab = anime ? 'anime' : mediaType === 'movie' ? 'movies' : 'tv';
  const format = anime
    ? mediaType === 'movie'
      ? 'anime-movie'
      : 'anime-series'
    : mediaType === 'movie'
    ? 'movie'
    : 'tv';

  const title = raw.title || raw.name || 'Untitled';
  const releaseDate = (raw.releaseDate || raw.firstAirDate || '').trim().slice(0, 10);
  const year = releaseDate.slice(0, 4);
  const poster = raw.posterPath
    ? `https://image.tmdb.org/t/p/w500${raw.posterPath}`
    : '';
  const backdrop = raw.backdropPath
    ? `https://image.tmdb.org/t/p/w1280${raw.backdropPath}`
    : poster;

  const genres = (raw.genreIds || [])
    .map((id) => TMDB_GENRES[id])
    .filter((g): g is string => Boolean(g));

  return {
    id: `tmdb-${mediaType}-${raw.id}`,
    tmdbId: raw.id,
    category,
    format,
    title,
    originalTitle: raw.originalTitle || raw.originalName,
    year,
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

interface SeerrArrServer {
  isDefault: boolean;
  is4k: boolean;
  activeDirectory: string;
  activeProfileId: number;
  activeAnimeDirectory?: string;
  activeAnimeProfileId?: number;
  seriesType?: string;
  animeSeriesType?: string;
  enableSeasonFolders?: boolean;
  minimumAvailability?: string;
}

function findDefault(servers: SeerrArrServer[]): SeerrArrServer {
  const server = servers.find((s) => s.isDefault && !s.is4k) ?? servers.find((s) => !s.is4k);
  if (!server) throw new Error('Seerr is not connected to this service');
  return server;
}

export class SeerrError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
  }
}

export class SeerrClient {
  private readonly detailCache = new Map<string, { at: number; data: TmdbDetailDto }>();
  private readonly relatedMovies = new TitleAnswers<SpecialMovieHint[]>(24 * 60 * 60_000);
  private readonly paginator: DiscoverPaginator<DiscoverMediaDto>;

  constructor(
    private readonly address: Live<string>,
    private readonly keyLoader: ServiceKeyLoader,
    pageSize = DISCOVER_PAGE_SIZE
  ) {
    this.paginator = new DiscoverPaginator<DiscoverMediaDto>(pageSize);
  }

  private get baseUrl(): string {
    return readLive(this.address);
  }

  /** False when this host has no Seerr. */
  get isOn(): boolean {
    return Boolean(this.baseUrl);
  }

  private async resolveHeaders() {
    if (!this.baseUrl) throw new Error('Seerr is not connected');
    let { seerr } = this.keyLoader.getKeys();
    if (!seerr && typeof this.keyLoader.ensureKeys === 'function') {
      ({ seerr } = await this.keyLoader.ensureKeys());
    }
    return {
      'Content-Type': 'application/json',
      'X-Api-Key': seerr,
    };
  }

  private async fetchPage(
    endpoint: string,
    fallbackType: 'movie' | 'tv',
    page: number,
    statusHint?: string,
    requirePoster = true
  ): Promise<UpstreamPage<DiscoverMediaDto>> {
    const headers = await this.resolveHeaders();
    const res = await fetchFrom('Seerr', `${this.baseUrl}${endpoint}`, {
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new SeerrError(`Seerr has a problem (${res.status})`, res.status);
    const data = (await res.json()) as {
      results?: SeerrResultDto[];
      totalPages?: number;
      totalResults?: number;
    };
    const rawResults = data.results || [];
    const items = rawResults
      .map((r) => mapSeerrItem(r, fallbackType, statusHint))
      .filter((x): x is DiscoverMediaDto => Boolean(x && (!requirePoster || x.poster)));
    const rawTotal = Number(data.totalPages) || (rawResults.length > 0 ? page : 1);
    const totalPages =
      data.totalResults === 0 ? 1 : Math.min(MAX_DISCOVER_PAGES, Math.max(1, rawTotal));
    return { items, totalPages, rawCount: rawResults.length };
  }

  private async fetchAnimeUpstreamPage(
    upstreamPage: number,
    sort: DiscoverSortMode,
    dir: SortDirection,
    status: DiscoverStatusFilter,
    season: string
  ): Promise<UpstreamPage<DiscoverMediaDto>> {
    const tvHint = status === 'releasing' ? 'Releasing' : status === 'finished' ? 'Finished' : undefined;
    const movieHint = status === 'finished' ? 'Released' : undefined;
    const includeMovies = status !== 'releasing';
    const [tvSettled, movieSettled] = await Promise.allSettled([
      this.fetchPage(
        buildDiscoverEndpoint('tv', upstreamPage, [16], sort, dir, status, season, 'ja'),
        'tv',
        upstreamPage,
        tvHint
      ),
      includeMovies
        ? this.fetchPage(
            buildDiscoverEndpoint('movie', upstreamPage, [16], sort, dir, status, season, 'ja'),
            'movie',
            upstreamPage,
            movieHint
          )
        : Promise.resolve(null),
    ]);

    const tvFailed = tvSettled.status === 'rejected';
    const movieFailed = includeMovies && movieSettled.status === 'rejected';
    const tvOk = tvSettled.status === 'fulfilled' ? tvSettled.value : null;
    const movieOk = movieSettled.status === 'fulfilled' ? movieSettled.value : null;

    if (tvFailed || movieFailed || (!tvOk && !movieOk)) {
      const err =
        tvSettled.status === 'rejected'
          ? tvSettled.reason
          : movieSettled.status === 'rejected'
          ? movieSettled.reason
          : new Error('Failed to load anime titles');
      throw err instanceof Error ? err : new Error(String(err));
    }

    const items = interleaveUnique(tvOk?.items ?? [], movieOk?.items ?? []);
    if (sort === 'newest') {
      const ascending = dir === 'asc';
      items.sort((a, b) => {
        const da = a.releaseDate || '';
        const db = b.releaseDate || '';
        if (!da && !db) return 0;
        if (!da) return 1;
        if (!db) return -1;
        return ascending ? da.localeCompare(db) : db.localeCompare(da);
      });
    } else if (sort === 'rating') {
      items.sort((a, b) => (dir === 'asc' ? a.rating - b.rating : b.rating - a.rating));
    }
    const totalPages = Math.min(
      MAX_DISCOVER_PAGES,
      Math.max(1, tvOk?.totalPages ?? 0, movieOk?.totalPages ?? 0)
    );
    const rawCount = (tvOk?.rawCount ?? 0) + (movieOk?.rawCount ?? 0);
    return { items, totalPages, rawCount };
  }

  async discover(
    tab: DiscoverTab,
    page = 1,
    options: DiscoverOptions = {}
  ): Promise<DiscoverPageDto> {
    const safePage = Math.min(MAX_DISCOVER_PAGES, Math.max(1, Math.floor(page) || 1));
    const sort: DiscoverSortMode = options.sort || 'newest';
    const status: DiscoverStatusFilter = options.status || 'all';
    const dir: SortDirection = options.dir || defaultDiscoverSortDir(sort, status);
    const season = seasonRange(options.season) ? options.season! : '';
    const genreName = options.genre && options.genre !== 'All' ? options.genre.trim() : '';
    const genres = getDiscoverGenres(tab);
    const statusHint =
      status === 'releasing' ? 'Releasing' : status === 'finished' ? 'Finished' : undefined;
    const exclude = options.exclude;

    if (tab === 'movies') {
      const genreId = genreName ? MOVIE_DISCOVER_GENRES[genreName] : undefined;
      const packed = await this.paginator.getPage(
        `movies:${genreName}:${sort}:${dir}:${status}:${season}`,
        safePage,
        (u) =>
          this.fetchPage(
            buildDiscoverEndpoint('movie', u, genreId ? [genreId] : [], sort, dir, status, season),
            'movie',
            u,
            status === 'finished' ? 'Released' : undefined
          ),
        exclude
      );
      return { ...packed, genres };
    }

    if (tab === 'tv') {
      const genreId = genreName ? TV_DISCOVER_GENRES[genreName] : undefined;
      const packed = await this.paginator.getPage(
        `tv:${genreName}:${sort}:${dir}:${status}:${season}`,
        safePage,
        (u) =>
          this.fetchPage(
            buildDiscoverEndpoint('tv', u, genreId ? [genreId] : [], sort, dir, status, season),
            'tv',
            u,
            statusHint
          ),
        exclude
      );
      return { ...packed, genres };
    }

    if (tab === 'anime') {
      const packed = await this.paginator.getPage(
        `anime:${sort}:${dir}:${status}:${season}`,
        safePage,
        (u) =>
          this.fetchAnimeUpstreamPage(
            u,
            sort,
            dir,
            status,
            season
          ),
        exclude
      );
      return { ...packed, genres };
    }

    const packed = await this.paginator.getPage(
      'trending',
      safePage,
      (u) => this.fetchPage(`/api/v1/discover/trending?page=${u}`, 'movie', u),
      exclude
    );
    return { ...packed, genres: [] };
  }

  async search(
    query: string,
    page = 1,
    exclude?: (item: DiscoverMediaDto) => boolean,
    { tab = 'all', ...filters }: SearchFilters = {}
  ): Promise<DiscoverPageDto> {
    const safePage = Math.min(MAX_DISCOVER_PAGES, Math.max(1, Math.floor(page) || 1));
    const trimmed = query.trim();
    const needsStatus =
      tab === 'tv' && (filters.status === 'releasing' || filters.status === 'finished');
    const q = encodeURIComponent(trimmed);
    const packed = await this.paginator.getPage(
      `search:${needsStatus ? 'status:' : ''}${trimmed.toLowerCase()}`,
      safePage,
      async (u) => {
        const url = `/api/v1/search?query=${q}&page=${u}`;
        const found = await this.fetchPage(url, 'movie', u, undefined, false);
        return needsStatus ? { ...found, items: await this.withStatus(found.items) } : found;
      },
      (item) => Boolean(exclude?.(item)) || !matchesSearchFilters(item, filters)
    );
    return { ...packed, genres: getDiscoverGenres(tab) };
  }

  /** The results of a search do not say whether a show is still running. */
  private async withStatus(items: DiscoverMediaDto[]): Promise<DiscoverMediaDto[]> {
    return Promise.all(
      items.map(async (item) => {
        if (item.category !== 'tv') return item;
        const detail = await this.getMediaDetail('tv', item.tmdbId).catch(() => null);
        return detail ? { ...item, releaseStatus: detail.releaseStatus } : item;
      })
    );
  }

  /** Searches Seerr for theatrical films matching a series title (cached 24h). */
  async findRelatedMovies(title: string, originalTitle?: string): Promise<SpecialMovieHint[]> {
    const trimmed = title.trim();
    if (!this.isOn || !trimmed) return [];
    const seriesNames = [trimmed, originalTitle?.trim() ?? '']
      .map(normalizeTitleWords)
      .filter((name) => name.length >= 4);
    if (seriesNames.length === 0) return [];
    const cacheKey = [...new Set(seriesNames)].sort().join('|');
    return this.relatedMovies.get(cacheKey, async (forget) => {
      try {
        const headers = await this.resolveHeaders();
        const url = `${this.baseUrl}/api/v1/search?query=${encodeURIComponent(trimmed)}&page=1`;
        const res = await fetchFrom('Seerr', url, {
          headers,
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) {
          forget();
          return [];
        }
        const data = (await res.json()) as { results?: SeerrResultDto[] };
        const out: SpecialMovieHint[] = [];
        for (const item of data.results ?? []) {
          if (item.mediaType !== 'movie') continue;
          const rawTitles = [
            ...new Set([item.title, item.originalTitle].map((t) => t?.trim() ?? '').filter(Boolean)),
          ];
          const matchesSeries = rawTitles.some((raw) => {
            const padded = ` ${normalizeTitleWords(raw)} `;
            return seriesNames.some((seriesName) => padded.includes(` ${seriesName} `));
          });
          if (!matchesSeries) continue;
          out.push({
            titles: rawTitles,
            airDate: (item.releaseDate ?? '').trim().slice(0, 10),
            matchByTitle: true,
          });
        }
        return out;
      } catch {
        forget();
        return [];
      }
    });
  }

  async getMediaDetail(mediaType: 'movie' | 'tv', tmdbId: number): Promise<TmdbDetailDto | null> {
    if (!tmdbId || tmdbId <= 0) return null;
    const cacheKey = `${mediaType}:${tmdbId}`;
    const cached = this.detailCache.get(cacheKey);
    if (cached && Date.now() - cached.at < 5 * 60_000) {
      this.detailCache.delete(cacheKey);
      this.detailCache.set(cacheKey, cached);
      return cached.data;
    }
    if (cached) this.detailCache.delete(cacheKey);

    const headers = await this.resolveHeaders();
    const res = await fetchFrom('Seerr', `${this.baseUrl}/api/v1/${mediaType}/${tmdbId}`, {
      headers,
      signal: AbortSignal.timeout(8000),
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new SeerrError(`Seerr has a problem (${res.status})`, res.status);

    const raw = (await res.json()) as {
      title?: string;
      name?: string;
      originalLanguage?: string;
      originCountry?: string[];
      originalTitle?: string;
      originalName?: string;
      status?: string;
      firstAirDate?: string;
      releaseDate?: string;
      voteAverage?: number;
      voteCount?: number;
      overview?: string;
      posterPath?: string | null;
      backdropPath?: string | null;
      genres?: { id?: number; name: string }[];
      runtime?: number;
      episodeRunTime?: number[];
      productionCompanies?: { name?: string }[];
      networks?: { name?: string }[];
      credits?: {
        cast?: { id?: number; name?: string; character?: string; profilePath?: string | null }[];
      };
      seasons?: {
        seasonNumber: number;
        episodeCount?: number;
        posterPath?: string | null;
        overview?: string;
      }[];
    };

    const studioNames = (raw.productionCompanies?.length
      ? raw.productionCompanies
      : raw.networks || []
    )
      .map((c) => c.name?.trim() || '')
      .filter(Boolean);
    const studios = Array.from(new Set(studioNames));
    const studio = studios[0] || undefined;

    const cast: CastMemberDto[] = mergeCast(
      (raw.credits?.cast || [])
        .filter((p) => Boolean(p.name))
        .map((p) => ({
          personId: p.id,
          name: p.name!,
          character: p.character || '',
          profile: normalizeTmdbImage(p.profilePath, 'w185') || null,
        }))
    );

    let defaultRuntime =
      mediaType === 'movie'
        ? raw.runtime && raw.runtime > 0
          ? raw.runtime
          : undefined
        : raw.episodeRunTime?.find((n) => n > 0) || undefined;

    const episodes: TmdbDetailEpisodeDto[] = [];
    let hasSeasonFailure = false;

    if (mediaType === 'tv') {
      const seasonNums = (raw.seasons || [])
        .map((s) => s.seasonNumber)
        .filter((n) => Number.isFinite(n) && n >= 0)
        .sort((a, b) => a - b);

      if (seasonNums.length > 0) {
        const seasonPayloads = await Promise.all(
          seasonNums.map(async (sNum) => {
            try {
              const sRes = await fetch(
                `${this.baseUrl}/api/v1/tv/${tmdbId}/season/${sNum}`,
                { headers, signal: AbortSignal.timeout(8000) }
              );
              if (!sRes.ok) {
                // Nothing is counted from specials
                if (sNum > 0) hasSeasonFailure = true;
                return { sNum, episodes: [] };
              }
              const sData = (await sRes.json()) as {
                episodes?: {
                  episodeNumber?: number;
                  seasonNumber?: number;
                  name?: string;
                  overview?: string;
                  runtime?: number | null;
                  airDate?: string | null;
                  stillPath?: string | null;
                }[];
              };
              return { sNum, episodes: sData.episodes || [] };
            } catch {
              if (sNum > 0) hasSeasonFailure = true;
              return { sNum, episodes: [] };
            }
          })
        );

        for (const { sNum, episodes: list } of seasonPayloads) {
          for (const ep of list) {
            if (!ep.episodeNumber) continue;
            episodes.push({
              number: ep.episodeNumber,
              season: ep.seasonNumber ?? sNum,
              title: ep.name || `Episode ${ep.episodeNumber}`,
              overview: ep.overview || '',
              durationMin:
                ep.runtime && ep.runtime > 0 ? ep.runtime : sNum === 0 ? 0 : defaultRuntime || 0,
              airDate: ep.airDate || '',
              still: normalizeTmdbImage(ep.stillPath, 'w500'),
              downloaded: false,
              watched: false,
            });
          }
        }
      }
    }

    const regular = episodes.filter((e) => e.season > 0);
    if (!defaultRuntime && regular.length > 0) {
      defaultRuntime = usualRuntime(regular);
    }

    const genreIds = (raw.genres ?? [])
      .map((g) => g.id)
      .filter((id): id is number => typeof id === 'number');
    const anime = isSeerrItemAnime({
      genreIds,
      originalLanguage: raw.originalLanguage,
      originCountry: raw.originCountry,
    });
    const category: CategoryTab = anime ? 'anime' : mediaType === 'movie' ? 'movies' : 'tv';
    const format: TmdbDetailDto['format'] = anime
      ? mediaType === 'movie'
        ? 'anime-movie'
        : 'anime-series'
      : mediaType === 'movie'
      ? 'movie'
      : 'tv';

    const releaseDate = ((mediaType === 'tv' ? raw.firstAirDate : raw.releaseDate) ??
      raw.firstAirDate ??
      raw.releaseDate ??
      '')
      .trim()
      .slice(0, 10);

    const result: TmdbDetailDto = {
      tmdbId,
      mediaType,
      title: raw.title || raw.name || 'Untitled',
      originalTitle: raw.originalTitle || raw.originalName,
      category,
      format,
      year: releaseDate.slice(0, 4),
      releaseDate,
      ...readRating(raw),
      overview: raw.overview ?? '',
      poster: normalizeTmdbImage(raw.posterPath, 'w500'),
      backdrop: normalizeTmdbImage(raw.backdropPath, 'w1280'),
      genres: [...new Set((raw.genres ?? []).map((g) => TMDB_GENRES[g.id ?? 0] ?? g.name))],
      language: raw.originalLanguage,
      releaseStatus: resolveReleaseStatus(raw.status, releaseDate, mediaType),
      studio,
      studios: studios.length > 0 ? studios : undefined,
      runtimeMin: defaultRuntime,
      ...(hasSeasonFailure ? { incomplete: true as const } : countReleased(regular)),
      cast,
      seasons: raw.seasons?.map((season) => ({
        number: season.seasonNumber,
        poster: normalizeTmdbImage(season.posterPath, 'w500'),
        overview: season.overview ?? '',
      })),
      episodes,
    };

    if (!hasSeasonFailure) {
      if (this.detailCache.has(cacheKey)) {
        this.detailCache.delete(cacheKey);
      } else if (this.detailCache.size >= MAX_DETAIL_CACHE) {
        const oldestKey = this.detailCache.keys().next().value;
        if (oldestKey !== undefined) this.detailCache.delete(oldestKey);
      }
      this.detailCache.set(cacheKey, { at: Date.now(), data: result });
    }
    return result;
  }

  /** Sonarr numbers seasons like TVDB. With TMDB numbers, another season can be downloaded. */
  async hasSonarrSeasons(): Promise<boolean> {
    const headers = await this.resolveHeaders();
    const res = await fetchFrom('Seerr', `${this.baseUrl}/api/v1/settings/metadatas`, {
      headers,
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new SeerrError(`Seerr has a problem (${res.status})`, res.status);
    const { tv, anime } = (await res.json()) as { tv?: string; anime?: string };
    return tv === 'tvdb' && anime === 'tvdb';
  }

  async useSonarrSeasons(): Promise<void> {
    const headers = await this.resolveHeaders();
    const res = await fetchFrom('Seerr', `${this.baseUrl}/api/v1/settings/metadatas`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ tv: 'tvdb', anime: 'tvdb' }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`Seerr could not reach TVDB (${res.status})`);
    this.detailCache.clear();
  }

  private async getJson<T>(path: string): Promise<T> {
    const headers = await this.resolveHeaders();
    const res = await fetchFrom('Seerr', `${this.baseUrl}/api/v1/${path}`, {
      headers,
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new SeerrError(`Seerr has a problem (${res.status})`, res.status);
    return (await res.json()) as T;
  }

  async getOriginalTitle(tmdbId: number): Promise<string | null> {
    const detail = await this.getJson<{ originalName?: string }>(`tv/${tmdbId}`);
    return detail.originalName ?? null;
  }

  /** One title the way Discover shows it. */
  async getTitle(mediaType: 'movie' | 'tv', tmdbId: number): Promise<DiscoverMediaDto | null> {
    const raw = await this.getJson<SeerrResultDto & { genres?: { id: number }[] }>(
      `${mediaType}/${tmdbId}`
    );
    return mapSeerrItem({ ...raw, mediaType, genreIds: raw.genres?.map((g) => g.id) }, mediaType);
  }

  /** What people who liked a title also liked. */
  async getRecommended(mediaType: 'movie' | 'tv', tmdbId: number): Promise<DiscoverMediaDto[]> {
    const endpoint = `/api/v1/${mediaType}/${tmdbId}/recommendations?page=1`;
    return (await this.fetchPage(endpoint, mediaType, 1)).items;
  }

  /** The movies of the series a movie belongs to, with itself. */
  async getSameCollection(tmdbId: number): Promise<DiscoverMediaDto[]> {
    const { collection } = await this.getJson<{ collection?: { id: number } }>(`movie/${tmdbId}`);
    if (!collection) return [];
    const { parts } = await this.getJson<{ parts?: SeerrResultDto[] }>(
      `collection/${collection.id}`
    );
    return (parts ?? [])
      .map((part) => mapSeerrItem(part, 'movie'))
      .filter((item): item is DiscoverMediaDto => Boolean(item?.poster));
  }

  /** The videos TMDB has of a title in one language. */
  async getVideos(mediaType: 'movie' | 'tv', tmdbId: number, language = 'en') {
    const raw = await this.getJson<{
      originalTitle?: string;
      originalName?: string;
      originalLanguage?: string;
      relatedVideos?: RelatedVideo[];
    }>(`${mediaType}/${tmdbId}?language=${encodeURIComponent(language)}`);
    return {
      videos: raw.relatedVideos ?? [],
      originalTitle: raw.originalTitle ?? raw.originalName ?? '',
      language: raw.originalLanguage,
    };
  }

  /** Posters or backdrops of a title (main and seasons), and what tells it apart from others. */
  async getArtworkDetail(mediaType: 'movie' | 'tv', tmdbId: number, type: 'Primary' | 'Backdrop') {
    const raw = await this.getJson<{
      originalTitle?: string;
      originalName?: string;
      releaseDate?: string;
      firstAirDate?: string;
      externalIds?: { imdbId?: string | null; tvdbId?: number | null };
      posterPath?: string | null;
      backdropPath?: string | null;
      seasons?: Array<{ seasonNumber?: number; posterPath?: string | null }>;
    }>(`${mediaType}/${tmdbId}`);

    const seasonPosters = (raw.seasons ?? [])
      .filter((season) => (season.seasonNumber ?? 0) > 0)
      .map((season) => season.posterPath);
    const paths = type === 'Backdrop' ? [raw.backdropPath] : [raw.posterPath, ...seasonPosters];
    const { imdbId, tvdbId } = raw.externalIds ?? {};

    return {
      originalTitle: raw.originalTitle || raw.originalName || '',
      year: Number((raw.releaseDate || raw.firstAirDate || '').slice(0, 4)) || undefined,
      ids: {
        ...(imdbId ? { Imdb: imdbId } : {}),
        ...(tvdbId ? { Tvdb: String(tvdbId) } : {}),
      } as Record<string, string>,
      images: [...new Set(paths)]
        .filter((path) => Boolean(path))
        .map((path) => ({
          url: normalizeTmdbImage(path, 'original'),
          thumbnailUrl: normalizeTmdbImage(path, type === 'Backdrop' ? 'w780' : 'w500'),
          provider: 'TheMovieDb',
          width: 0,
          height: 0,
          rating: 0,
        })),
    };
  }

  async getTvdbId(tmdbId: number): Promise<number | null> {
    const detail = await this.getJson<{ externalIds?: { tvdbId?: number | null } }>(`tv/${tmdbId}`);
    return detail.externalIds?.tvdbId ?? null;
  }

  /** Folder and quality that are set in Seerr for new series. */
  async getSeriesDefaults(anime: boolean) {
    const server = findDefault(await this.getJson<SeerrArrServer[]>('settings/sonarr'));
    return {
      rootFolderPath: (anime && server.activeAnimeDirectory) || server.activeDirectory,
      qualityProfileId: (anime && server.activeAnimeProfileId) || server.activeProfileId,
      seriesType: anime ? server.animeSeriesType : server.seriesType,
      seasonFolder: server.enableSeasonFolders,
    };
  }

  async getMovieDefaults() {
    const server = findDefault(await this.getJson<SeerrArrServer[]>('settings/radarr'));
    return {
      rootFolderPath: server.activeDirectory,
      qualityProfileId: server.activeProfileId,
      minimumAvailability: server.minimumAvailability,
    };
  }

  async deleteMediaRecordByTmdb(tmdbId: number, mediaType: 'movie' | 'tv'): Promise<void> {
    try {
      const headers = await this.resolveHeaders();
      const res = await fetch(`${this.baseUrl}/api/v1/${mediaType}/${tmdbId}`, {
        headers,
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) return;
      const detail = (await res.json()) as { mediaInfo?: { id?: number } };
      if (detail.mediaInfo?.id) {
        const delRes = await fetch(`${this.baseUrl}/api/v1/media/${detail.mediaInfo.id}`, {
          method: 'DELETE',
          headers,
          signal: AbortSignal.timeout(8_000),
        });
        if (!delRes.ok && delRes.status !== 404) {
          console.warn(
            `[seerr] deleteMediaRecordByTmdb(${mediaType}:${tmdbId}) failed (${delRes.status})`
          );
        }
      }
    } catch {
      // Best-effort cleanup
    }
  }

  async ping(): Promise<{ ok: boolean; version?: string }> {
    try {
      const res = await fetch(`${this.baseUrl}/api/v1/status`, {
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return { ok: false };
      const data = (await res.json()) as { version?: string };
      return { ok: true, version: data.version };
    } catch {
      return { ok: false };
    }
  }

  async isInitialized(): Promise<boolean | null> {
    try {
      const res = await fetch(`${this.baseUrl}/api/v1/settings/public`, {
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { initialized?: boolean };
      return typeof data.initialized === 'boolean' ? data.initialized : null;
    } catch {
      return null;
    }
  }
}
