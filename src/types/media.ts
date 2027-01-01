import type { AniListStatus } from '../api/anilistApi';
import type { Download } from './downloads';
import type { CategoryTab } from './user';

export type MediaFormat = 'anime-series' | 'anime-movie' | 'movie' | 'tv';
export type LibraryStatus = 'ready' | 'saved' | 'discover';
export type SpecialKind = 'special' | 'ova' | 'recap' | 'movie';

export interface CastMember {
  name: string;
  character: string;
  profile: string | null;
}

export interface EpisodeItem {
  jellyfinEpisodeId?: string;
  season?: number;
  number: number;
  /** The file does not say which episode it is. */
  unnumbered?: boolean;
  specialKind?: SpecialKind;
  displaySeason?: number;
  afterEpisode?: number;
  /** Where it stands on the card of an AniList entry. In-season recaps are at halves. */
  place?: number;
  /** Set for AniList episodes not listed by TMDB or TheTVDB yet. */
  unlisted?: true;
  title: string;
  overview: string;
  durationMin: number;
  airDate: string;
  still: string;
  downloaded: boolean;
  watched: boolean;
  progressPct?: number;
  sizeGB?: number;
}

export type JoinedSeasons = Record<
  number,
  {
    from: number;
    to: number;
    /** Every number by its real one, when they do not simply go on. */
    numbers?: Record<number, number>;
  }
>;

/** What Jellyfin saved for a movie or series after playback stopped. */
export interface SavedWatchState {
  /** Library id of the movie or series. */
  id: string;
  watched?: boolean;
  resumeMinutes?: number;
  resumeRuntimeMin?: number;
  resumeSeason?: number;
  resumeEpisode?: number;
  lastPlayedAt?: string;
  nextMissing?: { season: number; episode: number };
  rewatch?: { seasons: number[] };
  episodes?: { jellyfinEpisodeId: string; watched: boolean; progressPct?: number }[];
  /** The same for every card of a series that is shown as several. */
  cards?: SavedWatchState[];
}

/** What a season has of its own. Either text is empty when it has none. */
export interface SeasonInfo {
  number: number;
  poster: string;
  overview: string;
}

export interface Trailer {
  /** Missing when it is for the whole series, or not certain. */
  season?: number;
  /** The id of the video on YouTube. */
  key: string;
  name: string;
}

export interface RelatedTitle {
  /** `movie:<TMDB id>`, `tv:<TMDB id>` or `al:<AniList id>`. */
  key: string;
  /** Missing when it can only be shown if it is in the library. */
  item?: MediaItem;
}

export interface MediaItem {
  id: string;
  /** Set for a card in Discover that is an entry of AniList. */
  anilist?: {
    id: number;
    /** The title it belongs to, like `tv:123`. Missing when the list of ids does not have it. */
    titleKey?: string;
    /** Other entries belong to the same title. */
    isShared: boolean;
  };
  /** Set when this is the card of one AniList entry. Others can have the same `tmdbId`. */
  entryId?: number;
  /** What is installed of a series that has cards, but on none of them. */
  isRest?: boolean;
  jellyfinId?: string;
  tmdbId: number;
  category: CategoryTab;
  format: MediaFormat;
  title: string;
  originalTitle?: string;
  year: string;
  releaseDate?: string;
  addedAt?: string;
  rating: number;
  /** Set when the rating comes from TMDB. */
  ratingVotes?: number;
  poster: string;
  backdrop: string;
  overview: string;
  genres: string[];
  /** Those of TMDB, for anime that shows the ones of AniList. */
  tmdbGenres?: string[];
  /** The original one, two letters. */
  language?: string;
  /** Where a new download of it is saved, when its collection says so. */
  folder?: string;
  /** The Jellyfin library it is in. */
  libraryId?: string;
  runtimeMin: number;
  /** The day each part of a series started. */
  startDates?: string[];
  /** The whole title, also what is not installed. Unknown for some titles. */
  episodesCount?: number;
  seasonsCount?: number;
  /**
   * Set when all seasons are one run without any, which is shown as one list: the running numbers
   * of each season. Files, progress, downloads and addresses keep the real season and number.
   */
  joined?: JoinedSeasons;
  hasSpecials?: boolean;
  /** Episode files in the library. */
  installedEpisodes?: number;
  /** A season that just started and is not installed, although the one before is. */
  newSeason?: number;
  /** What comes out next, also for titles that were never downloaded. */
  upcoming?: { label: string; airDate: string; isInstalled?: boolean }[];
  /** The same of other parts of the series on AniList, which have no card in the library. */
  partsUpcoming?: { label: string; airDate: string; entryId: number; title: string; poster: string }[];
  releaseStatus: string;
  studio: string;
  studios?: string[];
  libraryStatus: LibraryStatus;
  inWatchlist: boolean;
  sizeGB?: number;
  /** Disk space used by custom artwork saved in Yotsuba (bytes). */
  artworkBytes?: number;
  audioLabel?: string;
  subtitleLabel?: string;
  /** Whether the movie was watched, or everything that is installed of the series. */
  watched?: boolean;
  resumeMinutes?: number;
  /** Length of what is resumed: the movie or that one episode. */
  resumeRuntimeMin?: number;
  resumeSeason?: number;
  resumeEpisode?: number;
  /** When the resume point was last played (ISO time). */
  lastPlayedAt?: string;
  /** Where a season goes on after everything that is installed, when that episode is out. */
  nextMissing?: { season: number; episode: number };
  /** Set while it is watched again, with its own progress. A movie counts as season 1. */
  rewatch?: { seasons: number[] };
  /** Paused or dropped on AniList, and not played here since. */
  shelved?: boolean;
  /** Every status its seasons have on AniList. */
  listStatuses?: AniListStatus[];
  /** What is downloading for this title, or went wrong. */
  downloads?: Download[];
  cast: CastMember[];
  /** Everything below was asked for. Until then the page keeps its place. */
  isDetailLoaded?: boolean;
  /** Known once the title was opened. */
  seasons?: SeasonInfo[];
  episodes?: EpisodeItem[];
  /** The whole series and what else AniList links, in the order it came out. */
  related?: RelatedEntry[];
}

export interface RelatedEntry {
  /** How AniList calls it, like `SIDE_STORY`, or `SAME_SERIES` for what is further away. */
  relation: string;
  item: MediaItem;
}

export interface ScheduleEvent {
  id: string;
  mediaId: string;
  title: string;
  category: CategoryTab;
  subtitle: string;
  source: string;
  airDate: string;
  poster: string;
  monitored: boolean;
  tmdbId?: number;
  /** The dates of AniList are there too, which count for anime. */
  isLinked?: boolean;
  isInstalled?: boolean;
}

/** What has to be known about a title to download it. */
export type DownloadTitle = Pick<MediaItem, 'tmdbId' | 'entryId' | 'format' | 'title' | 'poster' | 'folder'>;

/** `failed` only while there is nothing older to show. */
export type ScheduleState = 'loading' | 'ready' | 'failed';

export interface ServiceHealth {
  id: string;
  name: string;
  status: 'healthy' | 'warning' | 'unknown';
  detail: string;
  url?: string;
  /** It answers, but something has to be set in the service itself. */
  fixInService?: boolean;
}
