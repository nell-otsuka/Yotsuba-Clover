import type { CastMemberDto, CategoryTab } from '../types.js';
import type { SpecialKind } from './specialsClassifier.js';

/** `titles` is Movies and TV Shows in one, for a search in both. */
export type DiscoverTab = CategoryTab | 'titles';
export type DiscoverSortMode = 'popular' | 'rating' | 'newest';
export type DiscoverStatusFilter = 'all' | 'upcoming' | 'releasing' | 'finished';
export type SortDirection = 'asc' | 'desc';

export interface DiscoverOptions {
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
}

export interface SeerrResultDto {
  id: number;
  mediaType?: 'movie' | 'tv' | 'person' | 'collection';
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
  /** Set when the library has a card for each AniList entry. */
  entryId?: number;
  /** Set for a card that is an entry of AniList. */
  anilist?: {
    id: number;
    /** The title it belongs to on TMDB, like `tv:123`. */
    titleKey?: string;
    /** Other entries belong to the same title. */
    isShared: boolean;
  };
  tmdbId: number;
  category: CategoryTab;
  format: 'anime-series' | 'anime-movie' | 'movie' | 'tv';
  title: string;
  originalTitle?: string;
  year: string;
  releaseDate: string;
  rating: number;
  /** Set when the rating comes from TMDB. */
  ratingVotes?: number;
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

export type SearchFilters = Pick<DiscoverOptions, 'status' | 'season'> & {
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

/** Movies first, then those only TV shows have. */
export const TMDB_GENRES: Record<number, string> = {
  28: 'Action',
  12: 'Adventure',
  16: 'Animation',
  35: 'Comedy',
  80: 'Crime',
  99: 'Documentary',
  18: 'Drama',
  10751: 'Family',
  14: 'Fantasy',
  36: 'History',
  27: 'Horror',
  10402: 'Music',
  9648: 'Mystery',
  10749: 'Romance',
  878: 'Sci-Fi',
  53: 'Thriller',
  10770: 'TV Movie',
  10752: 'War',
  37: 'Western',
  10759: 'Action & Adventure',
  10762: 'Kids',
  10763: 'News',
  10764: 'Reality',
  10765: 'Sci-Fi & Fantasy',
  10766: 'Soap',
  10767: 'Talk',
  10768: 'War & Politics',
};
