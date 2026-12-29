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
  /** `titles` is Movies and TV Shows in one. */
  tab: 'titles' | CategoryTab;
  query?: string;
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
}

function setOptionalParam(
  params: URLSearchParams,
  key: string,
  value: string | undefined,
  excluded?: string
): void {
  if (value && value !== excluded) params.set(key, value);
}

function buildDiscoverParams(input: DiscoverBrowseParams): URLSearchParams {
  const params = new URLSearchParams({ tab: input.tab });
  const library = input.library === 'not-in-library' ? input.library : undefined;
  const page = input.page && input.page > 1 ? String(input.page) : undefined;
  const entries: [string, string | undefined, string?][] = [
    ['q', input.query?.trim()],
    ['sort', input.sort, 'popular'],
    ['dir', input.dir],
    ['status', input.status, 'all'],
    ['season', input.season, 'all'],
    ['list', input.list, 'all'],
    ['library', library],
    ['page', page],
  ];
  for (const [key, value, excluded] of entries) {
    setOptionalParam(params, key, value, excluded);
  }
  return params;
}

export const discoverApi = {
  browse: (input: DiscoverBrowseParams) =>
    apiFetch<DiscoverBrowseResponse>(`/api/discover?${buildDiscoverParams(input).toString()}`),
  /** The title an AniList entry belongs to, null when nobody knows. */
  findAnimeTitle: (id: number) =>
    apiFetch<{ titleKey: string | null }>(`/api/discover/anime/${id}/title`),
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
