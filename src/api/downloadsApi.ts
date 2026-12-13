import { DownloadOverview, MediaItem, RecentImport, ReleaseSearchState } from '../types';
import { ApiError, apiFetch, readError } from './client';

type Target = Pick<MediaItem, 'tmdbId' | 'format' | 'title' | 'poster'>;

interface SearchOptions {
  /** Asks the sites again instead of using the last answer. */
  fresh: boolean;
  signal: AbortSignal;
  onUpdate: (state: ReleaseSearchState) => void;
}

const targetOf = ({ tmdbId, format, title, poster }: Target) => ({ tmdbId, format, title, poster });

const post = <T = { ok: boolean }>(path: string, body?: object) =>
  apiFetch<T>(path, {
    method: 'POST',
    body: body && JSON.stringify(body),
  });

const actOn = (id: string, action: 'retry' | 'replace' | 'cancel' | 'subtitles') =>
  post(`/api/downloads/${encodeURIComponent(id)}/${action}`);

export const downloadsApi = {
  getOverview: () => apiFetch<DownloadOverview>('/api/downloads'),

  getRecent: () => apiFetch<{ items: RecentImport[] }>('/api/downloads/recent'),

  /** Answers come in piece by piece, one line for each update. */
  searchReleases: async (
    item: Target,
    season: number | null,
    { fresh, signal, onUpdate }: SearchOptions
  ): Promise<void> => {
    const params = new URLSearchParams({
      tmdbId: String(item.tmdbId),
      format: item.format,
      title: item.title,
    });
    if (season !== null) params.set('season', String(season));
    if (fresh) params.set('fresh', '1');
    const res = await fetch(`/api/downloads/releases?${params}`, { credentials: 'include', signal });
    if (!res.ok || !res.body) throw new ApiError(await readError(res), res.status);

    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let rest = '';
    let finished = false;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const lines = (rest + value).split('\n');
      rest = lines.pop()!;
      for (const line of lines) {
        const update = JSON.parse(line) as ReleaseSearchState & { error?: string };
        if (update.error) throw new Error(update.error);
        finished = update.finished;
        onUpdate(update);
      }
    }
    if (!finished) throw new Error('The connection was lost during the search');
  },

  /** Fails with status 409 when this is downloading already, unless it may be replaced. */
  start: (
    item: Target,
    season: number | null,
    options: { releaseId?: string; replace?: boolean } = {}
  ) => post('/api/downloads', { ...targetOf(item), season, ...options }),

  retry: (id: string) => actOn(id, 'retry'),
  tryAnotherRelease: (id: string) => actOn(id, 'replace'),
  cancel: (id: string) => actOn(id, 'cancel'),
  searchSubtitles: (id: string) => actOn(id, 'subtitles'),

  dismiss: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/downloads/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  fetchSubtitles: (item: MediaItem) => post('/api/downloads/subtitles', targetOf(item)),

  /** Swaps a downloaded English subtitle that does not fit for another one. */
  replaceSubtitles: (item: MediaItem, episode?: { season: number; episode: number }) =>
    post<{ ok: boolean; replaced: boolean }>('/api/downloads/subtitles/replace', {
      ...targetOf(item),
      ...episode,
    }),

  /** A whole title stays on the list, with new pictures because Jellyfin deletes its own. */
  deleteFiles: (item: MediaItem, season?: number) =>
    post<{ ok: boolean; poster?: string; backdrop?: string }>('/api/downloads/free', {
      ...targetOf(item),
      season,
      keepInCatalog:
        season === undefined
          ? {
              id: item.id,
              tmdbId: item.tmdbId,
              category: item.category,
              format: item.format,
              title: item.title,
              year: item.year,
              rating: item.rating,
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
};
