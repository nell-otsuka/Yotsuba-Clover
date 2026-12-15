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

export const libraryApi = {
  getLibrary: () => apiFetch<{ items: MediaItem[] }>('/api/library'),

  getItemDetail: (jellyfinId: string) =>
    apiFetch<ItemDetailResponse>(`/api/library/${encodeURIComponent(jellyfinId)}/detail`),

  getTmdbDetail: (mediaType: 'movie' | 'tv', tmdbId: number) =>
    apiFetch<TmdbDetailResponse>(`/api/library/tmdb/${mediaType}/${tmdbId}`),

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
