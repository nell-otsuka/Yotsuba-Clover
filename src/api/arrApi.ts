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
  browse: (tab: 'all' | CategoryTab, query?: string) => {
    const params = new URLSearchParams({ tab });
    if (query?.trim()) params.set('q', query.trim());
    return apiFetch<{ items: MediaItem[] }>(`/api/discover?${params.toString()}`);
  },
};

export const scheduleApi = {
  getCalendar: (days = 21) =>
    apiFetch<{ events: ScheduleEvent[] }>(`/api/schedule?days=${days}`),
};

export interface DownloadSettings {
  minSeeders: number | null;
}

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
  getDownloadSettings: () => apiFetch<DownloadSettings>('/api/system/download-settings'),
  updateDownloadSettings: (settings: { minSeeders: number }) =>
    apiFetch<DownloadSettings>('/api/system/download-settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),
};
