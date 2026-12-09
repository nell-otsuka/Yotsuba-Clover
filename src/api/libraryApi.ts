import { EpisodeItem, MediaItem } from '../types';
import { apiFetch } from './client';

export interface ItemDetailResponse {
  episodes: EpisodeItem[];
  seasonsCount?: number;
  episodesCount?: number;
  sizeGB?: number;
}

export const libraryApi = {
  getLibrary: () => apiFetch<{ items: MediaItem[] }>('/api/library'),

  getItemDetail: (jellyfinId: string) =>
    apiFetch<ItemDetailResponse>(`/api/library/${encodeURIComponent(jellyfinId)}/detail`),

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
