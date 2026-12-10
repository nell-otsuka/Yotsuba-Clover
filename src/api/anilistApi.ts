import { apiFetch } from './client';

export interface AniListScrobbleResponse {
  ok?: boolean;
  skipped?: boolean;
  result?: {
    mediaId: number;
    title: string;
    progress: number;
    status: 'CURRENT' | 'COMPLETED';
  };
}

export interface AniListConfigResponse {
  clientId: string | null;
  authorizeUrl: string | null;
}

export const anilistApi = {
  getConfig: () => apiFetch<AniListConfigResponse>('/api/anilist/config'),

  connect: (token: string) =>
    apiFetch<{ ok: boolean; username: string }>('/api/anilist/connect', {
      method: 'POST',
      body: JSON.stringify({ token }),
    }),

  disconnect: () =>
    apiFetch<{ ok: boolean }>('/api/anilist/disconnect', {
      method: 'POST',
    }),

  scrobble: (payload: {
    title: string;
    episodeNumber: number;
    isMovie: boolean;
    manual?: boolean;
  }) =>
    apiFetch<AniListScrobbleResponse>('/api/anilist/scrobble', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
