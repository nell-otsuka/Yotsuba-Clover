import { apiFetch } from './client';

export type AniListStatus =
  'CURRENT' | 'PLANNING' | 'COMPLETED' | 'DROPPED' | 'PAUSED' | 'REPEATING';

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

export interface AniListEntry {
  status: AniListStatus;
  progress: number;
  /** How often it was watched again, without the rewatch that is running. */
  repeat?: number;
  /** In the score system of the user, 0 for none. Missing where nobody can change it. */
  score?: number;
}

/** How a user gives scores on AniList. */
export type AniListScoreFormat =
  'POINT_100' | 'POINT_10_DECIMAL' | 'POINT_10' | 'POINT_5' | 'POINT_3';

export interface AniListMatchResponse {
  state: AniListMatchState;
  /** Where a choice is saved: for the season, or for the later part of it that is asked about. */
  partKey: string;
  media?: AniListMedia;
  entry?: AniListEntry | null;
  scoreFormat?: AniListScoreFormat;
  /** What saving the current episode would change, or null when nothing would. */
  plan?: { progress?: number; status?: 'CURRENT' | 'COMPLETED' | 'REPEATING' } | null;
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
  /** Every episode of the season, with the day it aired. */
  episodes?: { number: number; airDate: string }[];
  /** The seasons before it, when no episode of them is missing. */
  before?: { airDate: string; count: number }[];
  /** Every special of the series, when it is one of them. */
  specials?: { number: number; airDate: string; title: string }[];
}

export interface AniListHistoryOverview {
  isOn: boolean;
  /** Everything marked as seen so far. */
  marked: number;
  /** What turning it on would mark right now. */
  waiting: { episodes: number; titles: number };
  /** Titles that are probably on the list, where only the user can tell. */
  unsure: AniListMatchQuery[];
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
    /** AniList did not answer, so the server sends it later. */
    isKept?: boolean;
  };
}

export interface AniListConfigResponse {
  /** The connected AniList account. */
  username: string | null;
  /** The host lets people sign in on AniList. Otherwise they copy and paste a token. */
  signsIn: boolean;
  /** Where to get a token. */
  authorizeUrl: string | null;
}

/** An approved AniList account, and the Yotsuba account that asked for it. */
export interface WaitingAniListAccount {
  anilistName: string;
  username: string;
}

export const anilistApi = {
  getConfig: () => apiFetch<AniListConfigResponse>('/api/anilist/config'),

  startSignIn: () =>
    apiFetch<{ url: string; appAddress: string }>('/api/anilist/sign-in', { method: 'POST' }),

  getWaiting: () => apiFetch<WaitingAniListAccount>('/api/anilist/waiting'),

  confirmWaiting: () => apiFetch<{ ok: boolean }>('/api/anilist/waiting', { method: 'POST' }),

  connect: (token: string) =>
    apiFetch<{ ok: boolean; username: string }>('/api/anilist/connect', {
      method: 'POST',
      body: JSON.stringify({ token }),
    }),

  disconnect: () =>
    apiFetch<{ ok: boolean }>('/api/anilist/disconnect', {
      method: 'POST',
    }),

  getHistory: () => apiFetch<AniListHistoryOverview>('/api/anilist/history'),

  /** `takeBack` also removes what was marked. */
  setHistory: (isOn: boolean, takeBack = false) =>
    apiFetch<{ ok: boolean }>('/api/anilist/history', {
      method: 'PUT',
      body: JSON.stringify({ isOn, takeBack }),
    }),

  /** `fromCopy` answers from the server's copy of the list, which can be a few minutes old. */
  getMatch: (query: AniListMatchQuery, fromCopy = false) =>
    apiFetch<AniListMatchResponse>('/api/anilist/match', {
      method: 'POST',
      body: JSON.stringify({ ...query, fromCopy }),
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

  /**
   * `itemId` lets a rewatch start or end here too. `null` takes the title off the list. The key tells
   * which season it is, since AniList can have one season as several entries.
   */
  saveEntry: (
    { key, legacyKey }: AniListMatchQuery,
    mediaId: number,
    entry: AniListEntry | null,
    itemId: string
  ) =>
    apiFetch<{ entry: AniListEntry | null }>(
      `/api/anilist/entries/${mediaId}${entry ? '' : `?${new URLSearchParams({ key, ...(legacyKey && { legacyKey }) })}`}`,
      entry
        ? {
            method: 'PUT',
            body: JSON.stringify({
              ...entry,
              repeat: entry.repeat ?? 0,
              score: entry.score ?? 0,
              itemId,
              key,
              legacyKey,
            }),
          }
        : { method: 'DELETE' }
    ),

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
