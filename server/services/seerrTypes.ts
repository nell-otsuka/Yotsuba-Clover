import type { CastMemberDto, CategoryTab } from '../types.js';
import type { SpecialKind } from './specialsClassifier.js';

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

export interface DiscoverPageDto {
  items: DiscoverMediaDto[];
  page: number;
  totalPages: number;
  genres: string[];
}

export interface SeerrResultDto {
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

export type SearchFilters = Pick<DiscoverOptions, 'genre' | 'status' | 'season'> & {
  tab?: DiscoverTab;
};

export interface SeerrArrServer {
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

export interface SeerrRawDetail {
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
}

export interface SeerrSeasonEpisode {
  episodeNumber?: number;
  seasonNumber?: number;
  name?: string;
  overview?: string;
  runtime?: number | null;
  airDate?: string | null;
  stillPath?: string | null;
}

export interface SeerrArtworkRaw {
  originalTitle?: string;
  originalName?: string;
  releaseDate?: string;
  firstAirDate?: string;
  externalIds?: { imdbId?: string | null; tvdbId?: number | null };
  posterPath?: string | null;
  backdropPath?: string | null;
  seasons?: Array<{ seasonNumber?: number; posterPath?: string | null }>;
}

export class SeerrError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
  }
}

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

export const MOVIE_DISCOVER_GENRES: Record<string, number> = {};
export const TV_DISCOVER_GENRES: Record<string, number> = {};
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

export function getDiscoverGenres(tab: DiscoverTab): string[] {
  if (tab === 'movies') return Object.keys(MOVIE_DISCOVER_GENRES);
  if (tab === 'tv') return Object.keys(TV_DISCOVER_GENRES);
  return [];
}
