import type {
  CastMember,
  CategoryTab,
  EpisodeItem,
  JoinedSeasons,
  MediaFormat,
  MediaItem,
  RelatedTitle,
  SavedWatchState,
  SeasonInfo,
  Trailer,
  WatchParty,
} from '../types';
import { apiFetch } from './client';

export interface ItemDetailResponse {
  episodes: EpisodeItem[];
  sizeGB?: number;
  watched?: boolean;
  resumeMinutes?: number;
  resumeRuntimeMin?: number;
  resumeSeason?: number;
  resumeEpisode?: number;
  lastPlayedAt?: string;
  nextMissing?: { season: number; episode: number };
  rewatch?: { seasons: number[] };
}

export interface TmdbDetailResponse {
  tmdbId: number;
  mediaType: 'movie' | 'tv';
  title: string;
  originalTitle?: string;
  category: CategoryTab;
  format: MediaFormat;
  year: string;
  releaseDate: string;
  rating: number;
  ratingVotes: number;
  overview: string;
  poster: string;
  backdrop: string;
  genres: string[];
  tmdbGenres?: string[];
  /** The original one, two letters. */
  language?: string;
  releaseStatus: string;
  studio?: string;
  studios?: string[];
  runtimeMin?: number;
  seasonsCount?: number;
  joined?: JoinedSeasons;
  episodesCount?: number;
  /** The season that started last. */
  latestSeason?: { number: number; startedAt: string };
  cast: CastMember[];
  seasons?: SeasonInfo[];
  episodes: EpisodeItem[];
  /** Set when some seasons could not be loaded, so nothing may be counted from them. */
  incomplete?: true;
}

/** One AniList entry, with what is installed of it. */
export type AnimeCardResponse = Omit<
  MediaItem,
  'id' | 'libraryStatus' | 'inWatchlist' | 'isDetailLoaded' | 'jellyfinId'
> & { entryId: number; episodes: EpisodeItem[] };

export type ArtworkType = 'Primary' | 'Backdrop';

export interface RemoteArtworkOption {
  url: string;
  thumbnailUrl: string;
  provider: string;
  width: number;
  height: number;
  /** Missing when the source does not say it. An empty text means a picture without words. */
  language?: string;
  rating: number;
  /** The title a picture belongs to, when it was found by name. */
  caption?: string;
}

/** Everything of a title, one of its seasons, or single episodes. */
export interface MarkChoice {
  watched: boolean;
  season?: number;
  episodes?: { season: number; number: number }[];
}

export const libraryApi = {
  getLibrary: () => apiFetch<{ items: MediaItem[] }>('/api/library'),

  getItemDetail: (jellyfinId: string) =>
    apiFetch<ItemDetailResponse>(`/api/library/${encodeURIComponent(jellyfinId)}/detail`),

  getAnimeCard: (entryId: number, jellyfinId?: string) =>
    apiFetch<AnimeCardResponse>(
      `/api/library/anime/${entryId}${jellyfinId ? `?${new URLSearchParams({ jellyfinId })}` : ''}`
    ),

  /** Starts over with the given seasons, or with everything. */
  startRewatch: (jellyfinId: string, choice: { seasons?: number[]; entryId?: number }) =>
    apiFetch<{ saved: SavedWatchState }>(`/api/library/${encodeURIComponent(jellyfinId)}/rewatch`, {
      method: 'PUT',
      body: JSON.stringify(choice),
    }),

  /** Brings back what was seen before. */
  stopRewatch: (jellyfinId: string, entryId?: number) =>
    apiFetch<{ saved: SavedWatchState }>(
      `/api/library/${encodeURIComponent(jellyfinId)}/rewatch${entryId ? `?entryId=${entryId}` : ''}`,
      { method: 'DELETE' }
    ),

  setWatched: (jellyfinId: string, choice: MarkChoice) =>
    apiFetch<{ saved: SavedWatchState; aniList?: 'kept' | 'failed' }>(
      `/api/library/${encodeURIComponent(jellyfinId)}/watched`,
      { method: 'PUT', body: JSON.stringify(choice) }
    ),

  /** Until it is played again. A card goes by its own id. */
  leaveContinueWatching: (jellyfinId: string) =>
    apiFetch<{ ok: boolean }>(`/api/library/${encodeURIComponent(jellyfinId)}/continue`, {
      method: 'DELETE',
    }),

  getTmdbDetail: (mediaType: 'movie' | 'tv', tmdbId: number) =>
    apiFetch<TmdbDetailResponse>(`/api/library/tmdb/${mediaType}/${tmdbId}`),

  getTrailers: (mediaType: 'movie' | 'tv', tmdbId: number) =>
    apiFetch<{ trailers: Trailer[] }>(`/api/library/trailers/${mediaType}/${tmdbId}`),

  getRelated: (mediaType: 'movie' | 'tv', tmdbId: number) =>
    apiFetch<{ titles: RelatedTitle[] }>(`/api/library/related/${mediaType}/${tmdbId}`),

  getRecommended: (entryId: number) =>
    apiFetch<{ titles: RelatedTitle[] }>(`/api/anime/${entryId}/recommended`),

  getRemoteImages: (jellyfinId: string, type: ArtworkType) =>
    apiFetch<{ images: RemoteArtworkOption[]; providers: string[] }>(
      `/api/library/${encodeURIComponent(jellyfinId)}/remote-images?type=${type}`
    ),

  getTmdbRemoteImages: (
    mediaType: 'movie' | 'tv',
    tmdbId: number,
    type: ArtworkType,
    title?: string
  ) => {
    const params = new URLSearchParams({ type });
    if (title) params.set('title', title);
    return apiFetch<{ images: RemoteArtworkOption[]; providers: string[] }>(
      `/api/library/tmdb/${mediaType}/${tmdbId}/remote-images?${params.toString()}`
    );
  },

  searchArtwork: (query: string, type: ArtworkType) =>
    apiFetch<{ images: RemoteArtworkOption[]; providers: string[] }>(
      `/api/library/artwork-search?${new URLSearchParams({ type, query })}`
    ),

  applyArtwork: (
    payload:
      | {
          tmdbId: number;
          entryId?: number;
          mediaType: 'movie' | 'tv';
          jellyfinId?: string;
          type: ArtworkType;
          imageUrl: string;
          providerName?: string;
        }
      | {
          tmdbId: number;
          entryId?: number;
          mediaType: 'movie' | 'tv';
          jellyfinId?: string;
          type: ArtworkType;
          dataUrl: string;
        }
  ) =>
    apiFetch<{ poster: string; backdrop: string; artworkBytes: number }>('/api/library/artwork', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  addToCatalog: (item: MediaItem) =>
    apiFetch<{ item: MediaItem }>('/api/library/catalog', {
      method: 'POST',
      body: JSON.stringify({ ...item, genres: item.tmdbGenres ?? item.genres }),
    }),

  removeFromCatalog: (id: string, mediaType: 'movie' | 'tv', tmdbId: number) =>
    apiFetch<{ ok: boolean }>(
      `/api/library/catalog/${encodeURIComponent(id)}?mediaType=${mediaType}&tmdbId=${tmdbId}`,
      { method: 'DELETE' }
    ),
};

export const watchPartyApi = {
  list: async () => (await apiFetch<{ parties: WatchParty[] }>('/api/watch-parties')).parties,
};
