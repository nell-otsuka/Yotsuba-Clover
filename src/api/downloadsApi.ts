import type {
  DownloadOverview,
  DownloadStart,
  DownloadTitle,
  MediaItem,
  RecentImport,
  ReleaseContents,
  ReleaseSearchState,
  SeasonChoice,
} from '../types';
import { isMovieFormat } from '../utils/format';
import { apiFetch, apiRequest, NO_ANSWER } from './client';

interface SearchOptions {
  /** Asks the sites again instead of using the last answer. */
  fresh: boolean;
  /** Which specials, when the season is 0. */
  specials?: number[];
  signal: AbortSignal;
  onUpdate: (state: ReleaseSearchState) => void;
}

const targetOf = ({ tmdbId, entryId, format, title, poster, folder }: DownloadTitle) => ({
  tmdbId,
  entryId,
  format,
  title,
  poster,
  folder,
});

/** What the server needs to keep a title in the library without its files. */
const keptFields = (item: MediaItem) => ({
  id: item.id,
  tmdbId: item.tmdbId,
  poster: item.entryId ? item.poster : undefined,
  backdrop: item.entryId ? item.backdrop : undefined,
  category: item.category,
  format: item.format,
  title: item.title,
  originalTitle: item.originalTitle,
  year: item.year,
  releaseDate: item.releaseDate,
  rating: item.rating,
  overview: item.overview,
  genres: item.tmdbGenres ?? item.genres,
  runtimeMin: item.runtimeMin,
  episodesCount: item.episodesCount,
  seasonsCount: item.seasonsCount,
  releaseStatus: item.releaseStatus,
  studio: item.studio,
  studios: item.studios,
});

/** What is installed of a card. Another card can have the rest of the season. */
function listOwn({ entryId, isRest, format, episodes }: MediaItem, season?: number) {
  if (isMovieFormat(format) || !(entryId || isRest)) return undefined;
  const own = (episodes ?? []).filter(
    (ep) => ep.downloaded && (season === undefined || (ep.season ?? 1) === season)
  );
  // Without a list the server would delete the whole series
  if (own.length === 0) throw new Error('Its episodes could not be loaded');
  return own.map((ep) => ({ season: ep.season ?? 1, number: ep.number }));
}

const post = <T = { ok: boolean }>(path: string, body?: object) =>
  apiFetch<T>(path, {
    method: 'POST',
    body: body && JSON.stringify(body),
  });

const actOn = (id: string, action: 'retry' | 'cancel' | 'subtitles') =>
  post(`/api/downloads/${encodeURIComponent(id)}/${action}`);

export const downloadsApi = {
  getOverview: () => apiFetch<DownloadOverview>('/api/downloads'),

  getRecent: () => apiFetch<{ items: RecentImport[] }>('/api/downloads/recent'),

  /** Answers come in piece by piece, one line for each update. */
  searchReleases: async (
    item: DownloadTitle,
    season: SeasonChoice,
    { fresh, specials, signal, onUpdate }: SearchOptions
  ): Promise<void> => {
    const params = new URLSearchParams({
      tmdbId: String(item.tmdbId),
      format: item.format,
      title: item.title,
    });
    if (season !== null) params.set('season', String(season));
    if (specials) params.set('episodes', specials.join(','));
    if (item.folder) params.set('folder', item.folder);
    if (fresh) params.set('fresh', '1');
    const res = await apiRequest(`/api/downloads/releases?${params}`, { signal });
    if (!res.body) throw new Error(NO_ANSWER);

    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let rest = '';
    let finished = false;
    let streamDone = false;

    const handleLine = (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed) return;
      const update = JSON.parse(trimmed) as ReleaseSearchState & { error?: string };
      if (update.error) throw new Error(update.error);
      finished = update.finished;
      onUpdate(update);
    };

    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          streamDone = true;
          break;
        }
        const lines = (rest + value).split('\n');
        rest = lines.pop() ?? '';
        for (const line of lines) {
          handleLine(line);
        }
      }
      if (rest.trim()) {
        handleLine(rest);
      }
    } finally {
      if (!streamDone) {
        await reader.cancel().catch(() => undefined);
      }
      reader.releaseLock();
    }
    if (!finished) throw new Error('The connection was lost during the search');
  },

  /** The episodes inside a release. */
  readContents: (
    { tmdbId, format, title }: DownloadTitle,
    season: number,
    releaseId: string,
    signal: AbortSignal
  ) => {
    const values = { tmdbId: String(tmdbId), format, title, season: String(season), releaseId };
    return apiFetch<ReleaseContents>(
      `/api/downloads/releases/contents?${new URLSearchParams(values)}`,
      { signal }
    );
  },

  /** Fails with status 409 when this is downloading already, unless it may be replaced. */
  start: (item: MediaItem, season: SeasonChoice, options: DownloadStart) =>
    post('/api/downloads', {
      ...targetOf(item),
      season,
      ...options,
      keepInCatalog: options.replacing ? keptFields(item) : undefined,
    }),

  /** The ids of titles whose next releases are downloaded by themselves. */
  listAutomatic: () => apiFetch<{ ids: string[] }>('/api/downloads/upcoming'),
  setAutomatic: (title: DownloadTitle, isOn: boolean) =>
    apiFetch<{ ok: boolean }>('/api/downloads/upcoming', {
      method: 'PUT',
      body: JSON.stringify({ ...targetOf(title), isOn }),
    }),

  retry: (id: string) => actOn(id, 'retry'),
  cancel: (id: string) => actOn(id, 'cancel'),
  searchSubtitles: (id: string) => actOn(id, 'subtitles'),

  dismiss: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/downloads/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  /** A whole title stays on the list, preserving any custom artwork stored in Yotsuba. */
  deleteFiles: (item: MediaItem, season?: number) =>
    post<{ ok: boolean; poster?: string; backdrop?: string; artworkBytes?: number }>('/api/downloads/free', {
      ...targetOf(item),
      season,
      episodes: listOwn(item, season),
      keepInCatalog: season === undefined && !item.isRest ? keptFields(item) : undefined,
    }),
};
