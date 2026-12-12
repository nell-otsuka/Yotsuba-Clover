import { CategoryTab, MediaItem, ScheduleEvent, ServiceHealth } from '../types';
import { apiFetch } from './client';

export interface LiveSystemStatus {
  services: ServiceHealth[];
  vpnNode: string;
  canSwitchVpn: boolean;
  freeSpaceGB: number;
  totalSpaceGB: number;
  allHealthy: boolean;
  seasonsMatch: boolean;
}

export const discoverApi = {
  browse: (tab: 'all' | CategoryTab, query?: string, page?: number) => {
    const params = new URLSearchParams({ tab });
    if (query?.trim()) params.set('q', query.trim());
    if (page && page > 1) params.set('page', String(page));
    return apiFetch<{ items: MediaItem[] }>(`/api/discover?${params.toString()}`);
  },
};

export const scheduleApi = {
  getCalendar: (days = 21) =>
    apiFetch<{ events: ScheduleEvent[] }>(`/api/schedule?days=${days}`),
};

export const systemApi = {
  getStatus: () => apiFetch<LiveSystemStatus>('/api/system/status'),
  switchVpn: () =>
    apiFetch<{ ok: boolean; vpnNode: string }>('/api/system/vpn/switch', { method: 'POST' }),
  scanJellyfin: () =>
    apiFetch<{ ok: boolean }>('/api/system/jellyfin/scan', { method: 'POST' }),
  syncProwlarr: () =>
    apiFetch<{ ok: boolean }>('/api/system/prowlarr/sync', { method: 'POST' }),
  useSonarrSeasons: () =>
    apiFetch<{ ok: boolean }>('/api/system/seerr/seasons', { method: 'POST' }),
};
