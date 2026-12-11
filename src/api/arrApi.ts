import { CategoryTab, MediaItem, ReleaseCandidate, ScheduleEvent, ServiceHealth } from '../types';
import { apiFetch } from './client';

export interface LiveQueueItem {
  id: string;
  source: 'sonarr' | 'radarr';
  queueId: number;
  arrMediaId: number;
  tmdbId: number;
  title: string;
  category: CategoryTab;
  seasons: number[];
  releaseTitle: string;
  downloadId?: string;
  progressPct: number;
  speedMBs: number;
  etaMin: number;
  seeds: number;
  sizeGB: number;
  status: string;
}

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

  requestMovie: (payload: { tmdbId: number; format: MediaItem['format'] }) =>
    apiFetch<{ ok: boolean }>('/api/discover/request', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

export const downloadsApi = {
  getQueue: () =>
    apiFetch<{ items: LiveQueueItem[]; totalSpeedMBs: number }>('/api/downloads/queue'),

  searchReleases: (item: MediaItem, seasonNumber?: number) => {
    const params = new URLSearchParams({
      tmdbId: String(item.tmdbId || 0),
      format: item.format,
      title: item.title,
    });
    if (seasonNumber) params.set('seasonNumber', String(seasonNumber));
    return apiFetch<{ releases: ReleaseCandidate[] }>(
      `/api/downloads/releases?${params.toString()}`
    );
  },

  grabRelease: (item: MediaItem, release: ReleaseCandidate) =>
    apiFetch<{ ok: boolean }>('/api/downloads/grab', {
      method: 'POST',
      body: JSON.stringify({
        source: release.source || 'prowlarr',
        guid: release.guid || '',
        indexerId: release.indexerId || 0,
        tmdbId: item.tmdbId,
        format: item.format,
      }),
    }),

  tryAnotherRelease: (item: MediaItem) =>
    apiFetch<{ ok: boolean }>('/api/downloads/swap', {
      method: 'POST',
      body: JSON.stringify({
        tmdbId: item.tmdbId,
        format: item.format,
        title: item.title,
        seasons: item.downloadSeasons,
        downloadId: item.downloadId,
      }),
    }),

  cancel: (item: MediaItem) =>
    apiFetch<{ ok: boolean }>('/api/downloads/cancel', {
      method: 'POST',
      body: JSON.stringify({
        tmdbId: item.tmdbId,
        format: item.format,
        title: item.title,
        seasons: item.downloadSeasons,
        downloadId: item.downloadId,
      }),
    }),

  deleteFiles: (item: MediaItem, seasonNumber?: number) =>
    apiFetch<{ ok: boolean }>('/api/downloads/free', {
      method: 'POST',
      body: JSON.stringify({
        tmdbId: item.tmdbId,
        format: item.format,
        title: item.title,
        seasonNumber,
        keepInCatalog:
          seasonNumber === undefined
            ? {
                id: item.id,
                tmdbId: item.tmdbId,
                category: item.category,
                format: item.format,
                title: item.title,
                year: item.year,
                rating: item.rating,
                poster: item.poster,
                backdrop: item.backdrop,
                overview: item.overview,
                genres: item.genres,
                runtimeMin: item.runtimeMin,
                episodesCount: item.episodesCount,
                seasonsCount: item.seasonsCount,
                releaseStatus: item.releaseStatus,
                studio: item.studio,
              }
            : undefined,
      }),
    }),

  downloadSeasons: (item: MediaItem, seasons: number[]) =>
    apiFetch<{ ok: boolean }>('/api/downloads/seasons', {
      method: 'POST',
      body: JSON.stringify({
        tmdbId: item.tmdbId,
        title: item.title,
        seasons,
      }),
    }),

  fetchSubtitles: (item: MediaItem) =>
    apiFetch<{ ok: boolean }>('/api/downloads/subtitles', {
      method: 'POST',
      body: JSON.stringify({
        tmdbId: item.tmdbId,
        format: item.format,
      }),
    }),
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
