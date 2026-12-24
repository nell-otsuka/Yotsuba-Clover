import { apiFetch } from './client';

export type AniListStatus = 'CURRENT' | 'PLANNING' | 'COMPLETED' | 'DROPPED' | 'PAUSED' | 'REPEATING';

export interface AniListMedia {
  id: number;
  format: string | null;
  episodes: number | null;
  year: number | null;
  title: { romaji?: string | null; english?: string | null; native?: string | null };
  cover?: string | null;
}

/**
 * `auto`: a sure match the app saved. `confirmed`: chosen by the user. `unsure`: a guess that is
 * never synced until confirmed. `none`: nothing found. `ignored`: the user chose not to sync.
 */
export type AniListMatchState = 'confirmed' | 'auto' | 'unsure' | 'none' | 'ignored';

export interface AniListMatchResponse {
  state: AniListMatchState;
  /** Where a choice for this episode is saved: one season can be several entries on AniList. */
  partKey: string;
  media?: AniListMedia;
  entry?: { status: AniListStatus; progress: number } | null;
  /** What saving the current episode would change, or null when nothing would. */
  plan?: { progress?: number; status?: 'CURRENT' | 'COMPLETED' } | null;
  candidates?: AniListMedia[];
}

export interface AniListMatchQuery {
  /** Stable `<tmdb-movie|tmdb-tv>-<tmdbId>:<season>` (falls back to `<library item id>:<season>`). */
  key: string;
  /** Previous `<library item id>:<season>` key so saved matches remain readable. */
  legacyKey?: string;
  title: string;
  originalTitle?: string;
  /** Year of this season, not of the whole series. */
  year?: number;
  isMovie: boolean;
  season: number;
  episode: number;
  /** The number the season starts at. */
  firstEpisode?: number;
}

export interface AniListScrobbleResponse {
  ok?: boolean;
  skipped?: boolean;
  result?: {
    mediaId: number;
    title: string;
    progress: number;
    status: AniListStatus | null;
    /** False when the entry was already at or past this episode and was left as it was. */
    changed: boolean;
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

  getMatch: (query: AniListMatchQuery) =>
    apiFetch<AniListMatchResponse>('/api/anilist/match', {
      method: 'POST',
      body: JSON.stringify(query),
    }),

  /** Saves the user's choice for a title. `null` means do not sync it. */
  setMatch: (query: AniListMatchQuery, mediaId: number | null, partKey?: string) =>
    apiFetch<{ ok: boolean }>('/api/anilist/match', {
      method: 'PUT',
      body: JSON.stringify({ ...query, mediaId, partKey }),
    }),

  search: (q: string) =>
    apiFetch<{ results: AniListMedia[] }>(`/api/anilist/search?q=${encodeURIComponent(q)}`),

  removeMatch: (key: string, legacyKey?: string) => {
    const query = legacyKey ? `?legacyKey=${encodeURIComponent(legacyKey)}` : '';
    return apiFetch<{ ok: boolean }>(`/api/anilist/matches/${encodeURIComponent(key)}${query}`, {
      method: 'DELETE',
    });
  },

  scrobble: (payload: {
    key: string;
    legacyKey?: string;
    episodeNumber: number;
    isMovie: boolean;
    manual?: boolean;
  }) =>
    apiFetch<AniListScrobbleResponse>('/api/anilist/scrobble', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
