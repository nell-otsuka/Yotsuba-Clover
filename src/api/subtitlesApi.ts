import type { MediaFormat } from '../types';
import { apiFetch } from './client';

export interface SubtitleProviderStatus {
  name: string;
  status: string;
  retry: string;
  healthy: boolean;
}

export interface ManagedSubtitleTrack {
  index: number;
  trackKey: string;
  label: string;
  language: string;
  codec: string;
  isExternal: boolean;
  hidden: boolean;
  forced: boolean;
  hi: boolean;
  path: string | null;
  /** How the text goes with what is said in the video. Null until it was checked. */
  fit?: 'fits' | 'fixed' | 'partial' | 'unknown' | 'wrong' | null;
}

export interface SeriesSubtitleTrack {
  signature: string;
  label: string;
  language: string;
  codec: string;
  isExternal: boolean;
  forced: boolean;
  hi: boolean;
  episodeCount: number;
  hiddenCount: number;
  variantLabels: string[];
}

export interface SeriesSubtitleState {
  totalEpisodes: number;
  tracks: SeriesSubtitleTrack[];
}

export interface ManualSubtitleResult {
  id: string;
  provider: string;
  subtitle: string;
  releaseInfo: string;
  score: number;
  language: string;
  hi: boolean;
  forced: boolean;
  uploader: string;
  /** It was tried before and belongs to another film or version. */
  wrong?: boolean;
}

export interface SubtitleTargetQuery {
  tmdbId: number;
  format: MediaFormat;
  jellyfinItemId: string;
  season?: number;
  episode?: number;
}

function buildParams(q: SubtitleTargetQuery): string {
  const params = new URLSearchParams({
    tmdbId: String(q.tmdbId),
    format: q.format,
    jellyfinItemId: q.jellyfinItemId,
  });
  if (q.season !== undefined && q.episode !== undefined) {
    params.set('season', String(q.season));
    params.set('episode', String(q.episode));
  }
  return params.toString();
}

export const subtitlesApi = {
  getState: (q: SubtitleTargetQuery) =>
    apiFetch<{ providers: SubtitleProviderStatus[]; tracks: ManagedSubtitleTrack[] }>(
      `/api/subtitles/state?${buildParams(q)}`
    ),

  /** `episodes` leaves out everything else of the series. */
  getSeriesState: (seriesJellyfinId: string, season?: number, episodes?: string) => {
    const params = new URLSearchParams({ seriesJellyfinId });
    if (episodes) params.set('episodes', episodes);
    if (season !== undefined) params.set('season', String(season));
    return apiFetch<SeriesSubtitleState>(`/api/subtitles/series-state?${params.toString()}`);
  },

  search: (q: SubtitleTargetQuery) =>
    apiFetch<{ providers: SubtitleProviderStatus[]; results: ManualSubtitleResult[] }>(
      `/api/subtitles/search?${buildParams(q)}`
    ),

  download: (
    q: SubtitleTargetQuery,
    candidate: Pick<ManualSubtitleResult, 'provider' | 'subtitle' | 'releaseInfo' | 'hi' | 'forced'>
  ) =>
    apiFetch<{ ok: boolean }>('/api/subtitles/download', {
      method: 'POST',
      body: JSON.stringify({ ...q, ...candidate }),
    }),

  remove: (
    q: SubtitleTargetQuery,
    sub: { language: string; forced: boolean; hi: boolean; path: string }
  ) =>
    apiFetch<{ ok: boolean }>('/api/subtitles', {
      method: 'DELETE',
      body: JSON.stringify({ ...q, ...sub }),
    }),

  setVisibility: (jellyfinItemId: string, trackKey: string, hidden: boolean) =>
    apiFetch<{ hiddenKeys: string[] }>('/api/subtitles/visibility', {
      method: 'PATCH',
      body: JSON.stringify({ jellyfinItemId, trackKey, hidden }),
    }),

  setVisibilityBatch: (payload: {
    seriesJellyfinId: string;
    season?: number;
    /** As `<season>:<first>-<last>`, with commas between. */
    episodes?: string;
    signature?: string;
    match?: {
      label: string;
      language: string;
      codec: string;
      isExternal: boolean;
      forced?: boolean;
      hi?: boolean;
    };
    hidden: boolean;
  }) =>
    apiFetch<{ matchedEpisodes: number; totalEpisodes: number }>(
      '/api/subtitles/visibility/batch',
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    ),
};
