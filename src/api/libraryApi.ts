import { CastMember, CategoryTab, EpisodeItem, MediaFormat, MediaItem } from '../types';
import { apiFetch } from './client';

export interface ItemDetailResponse {
  episodes: EpisodeItem[];
  seasonsCount?: number;
  episodesCount?: number;
  sizeGB?: number;
  resumeMinutes?: number;
  resumeSeason?: number;
  resumeEpisode?: number;
  lastPlayedAt?: string;
}

export interface TmdbDetailResponse {
  tmdbId: number;
  mediaType: 'movie' | 'tv';
  title: string;
  category: CategoryTab;
  format: MediaFormat;
  year: string;
  releaseDate?: string;
  rating: number;
  overview: string;
  poster: string;
  backdrop: string;
  genres: string[];
  releaseStatus: string;
  studio?: string;
  studios?: string[];
  runtimeMin?: number;
  seasonsCount?: number;
  episodesCount?: number;
  cast: CastMember[];
  episodes: EpisodeItem[];
}

export type ArtworkType = 'Primary' | 'Backdrop';

export interface RemoteArtworkOption {
  url: string;
  thumbnailUrl: string;
  provider: string;
  width: number;
  height: number;
  language: string;
  rating: number;
}

export const libraryApi = {
  getLibrary: () => apiFetch<{ items: MediaItem[] }>('/api/library'),

  getItemDetail: (jellyfinId: string) =>
    apiFetch<ItemDetailResponse>(`/api/library/${encodeURIComponent(jellyfinId)}/detail`),

  getTmdbDetail: (mediaType: 'movie' | 'tv', tmdbId: number) =>
    apiFetch<TmdbDetailResponse>(`/api/library/tmdb/${mediaType}/${tmdbId}`),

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

  applyArtwork: (
    payload:
      | {
          tmdbId: number;
          mediaType: 'movie' | 'tv';
          jellyfinId?: string;
          type: ArtworkType;
          imageUrl: string;
          providerName?: string;
        }
      | {
          tmdbId: number;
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

  applyItemArtwork: (
    jellyfinId: string,
    payload:
      | { type: ArtworkType; imageUrl: string; providerName: string }
      | { type: ArtworkType; dataUrl: string }
  ) =>
    apiFetch<{ poster: string; backdrop: string; artworkBytes?: number }>(
      `/api/library/${encodeURIComponent(jellyfinId)}/images`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  addToCatalog: (item: MediaItem) =>
    apiFetch<{ item: MediaItem }>('/api/library/catalog', {
      method: 'POST',
      body: JSON.stringify(item),
    }),

  removeFromCatalog: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/library/catalog/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
};
