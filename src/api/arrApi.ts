import type { CategoryTab, MediaItem, ScheduleEvent, ServiceHealth } from '../types';
import type { AniListStatus } from './anilistApi';
import { apiFetch } from './client';

export interface LiveSystemStatus {
  services: ServiceHealth[];
  vpnNode: string | null;
  canSwitchVpn: boolean;
  isVpnDown: boolean;
  freeSpaceGB: number;
  totalSpaceGB: number;
  seasonsMatch: boolean;
}

export type DiscoverSortMode = 'popular' | 'rating' | 'newest';
export type DiscoverStatusFilter = 'all' | 'upcoming' | 'releasing' | 'finished';
export type ListStatusFilter = 'all' | AniListStatus;
export type SortDirection = 'asc' | 'desc';

export interface DiscoverBrowseParams {
  tab: 'all' | CategoryTab;
  query?: string;
  genre?: string;
  sort?: DiscoverSortMode;
  dir?: SortDirection;
  status?: DiscoverStatusFilter;
  season?: string;
  /** A status on the AniList list of the user. */
  list?: ListStatusFilter;
  library?: 'all' | 'not-in-library' | 'in-library';
  page?: number;
}

export interface DiscoverBrowseResponse {
  items: MediaItem[];
  page: number;
  totalPages: number;
  genres: string[];
}

export const discoverApi = {
  browse: ({ tab, query, genre, sort, dir, status, season, list, library, page }: DiscoverBrowseParams) => {
    const params = new URLSearchParams({ tab });
    if (query?.trim()) params.set('q', query.trim());
    if (genre && genre !== 'All') params.set('genre', genre);
    if (sort && sort !== 'newest') params.set('sort', sort);
    if (dir) params.set('dir', dir);
    if (status && status !== 'all') params.set('status', status);
    if (season && season !== 'all') params.set('season', season);
    if (list && list !== 'all') params.set('list', list);
    if (library === 'not-in-library') params.set('library', library);
    if (page && page > 1) params.set('page', String(page));
    return apiFetch<DiscoverBrowseResponse>(`/api/discover?${params.toString()}`);
  },
};

export const scheduleApi = {
  getCalendar: () => apiFetch<{ events: ScheduleEvent[]; isComplete: boolean }>('/api/schedule'),
};

export const systemApi = {
  getStatus: () => apiFetch<LiveSystemStatus>('/api/system/status'),
  switchVpn: () =>
    apiFetch<{ ok: boolean; vpnNode: string }>('/api/system/vpn/switch', { method: 'POST' }),
  scanJellyfin: () => apiFetch<{ ok: boolean }>('/api/system/jellyfin/scan', { method: 'POST' }),
  syncProwlarr: () => apiFetch<{ ok: boolean }>('/api/system/prowlarr/sync', { method: 'POST' }),
  useSonarrSeasons: () =>
    apiFetch<{ ok: boolean }>('/api/system/seerr/seasons', { method: 'POST' }),
};
