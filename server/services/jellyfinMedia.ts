import { sleep } from '../utils/sleep.js';
import type {
  ImportedMediaQuery,
  JellyfinItemDto,
  JellyfinTransport,
  MovieAddedInfo,
  MovieMediaSnapshot,
  RemoteSearchHit,
} from './jellyfinTypes.js';

const DATE_CREATED_PRESERVE_FIELDS = [
  'Overview', 'Genres', 'Tags', 'Taglines', 'Studios', 'People', 'ProviderIds',
  'OriginalTitle', 'SortName', 'DateCreated', 'CustomRating', 'ExternalUrls',
  'RemoteTrailers', 'ProductionLocations',
].join(',');

async function findItemsByTmdb(
  transport: JellyfinTransport,
  apiKey: string,
  opts: { tmdbId: number; itemType: 'Movie' | 'Series'; fields: string; signal?: AbortSignal }
): Promise<JellyfinItemDto[]> {
  if (!apiKey || opts.tmdbId <= 0) return [];
  const params = new URLSearchParams({
    Recursive: 'true',
    IncludeItemTypes: opts.itemType,
    AnyProviderIdEquals: `tmdb.${opts.tmdbId}`,
    Fields: opts.fields,
  });
  const res = await transport.request(`${transport.baseUrl()}/Items?${params.toString()}`, {
    headers: { Authorization: transport.authHeader(apiKey) },
    signal: opts.signal,
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { Items?: JellyfinItemDto[] };
  return (data.Items || []).filter((i) => Number(i.ProviderIds?.Tmdb) === opts.tmdbId);
}

async function fetchSeriesEpisodeStubs(
  transport: JellyfinTransport,
  apiKey: string,
  seriesId: string,
  signal?: AbortSignal
): Promise<JellyfinItemDto[] | null> {
  const epParams = new URLSearchParams({
    ParentId: seriesId,
    Recursive: 'true',
    IncludeItemTypes: 'Episode',
    Fields: 'ParentIndexNumber,IndexNumber',
  });
  const res = await transport.request(`${transport.baseUrl()}/Items?${epParams.toString()}`, {
    headers: { Authorization: transport.authHeader(apiKey) },
    signal,
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { Items?: JellyfinItemDto[] };
  return data.Items || [];
}

function matchesMovieImport(matches: JellyfinItemDto[], query: ImportedMediaQuery): boolean {
  if (!query.excludeJellyfinId) return true;
  if (matches.some((i) => i.Id !== query.excludeJellyfinId)) return true;
  const source = matches.find((i) => i.Id === query.excludeJellyfinId)?.MediaSources?.[0];
  const pathChanged =
    query.previousMediaPath !== undefined &&
    source?.Path !== undefined &&
    source.Path !== query.previousMediaPath;
  const sizeChanged =
    query.previousMediaSize !== undefined &&
    source?.Size !== undefined &&
    source.Size !== query.previousMediaSize;
  return pathChanged || sizeChanged;
}

function matchesSeriesImport(episodes: JellyfinItemDto[], query: ImportedMediaQuery): boolean {
  if (query.season === null) return episodes.length > 0;
  const inSeason = new Set(
    episodes
      .filter((e) => (e.ParentIndexNumber ?? 1) === query.season)
      .map((e) => e.IndexNumber ?? 0)
  );
  if (query.episodes.length === 0) return inSeason.size > 0;
  return query.episodes.every((num) => inSeason.has(num));
}

export async function hasImportedMedia(
  transport: JellyfinTransport,
  apiKey: string,
  query: ImportedMediaQuery,
  signal?: AbortSignal
): Promise<boolean> {
  if (!apiKey || query.tmdbId <= 0) return false;
  const itemType = query.mediaType === 'movie' ? 'Movie' : 'Series';
  const fields =
    query.mediaType === 'movie' && query.excludeJellyfinId
      ? 'ProviderIds,MediaSources'
      : 'ProviderIds';
  const matches = await findItemsByTmdb(transport, apiKey, {
    tmdbId: query.tmdbId, itemType, fields, signal,
  });
  if (matches.length === 0) return false;
  if (query.mediaType === 'movie') return matchesMovieImport(matches, query);
  const episodes = await fetchSeriesEpisodeStubs(transport, apiKey, matches[0].Id, signal);
  return episodes ? matchesSeriesImport(episodes, query) : false;
}

export async function getMediaItemIds(
  transport: JellyfinTransport,
  apiKey: string,
  query: { tmdbId: number; mediaType: 'movie' | 'tv'; season?: number | null; episodes?: number[] }
): Promise<string[]> {
  const itemType = query.mediaType === 'movie' ? 'Movie' : 'Series';
  const [match] = await findItemsByTmdb(transport, apiKey, {
    tmdbId: query.tmdbId, itemType, fields: 'ProviderIds', signal: AbortSignal.timeout(10_000),
  });
  if (!match) return [];
  if (query.mediaType === 'movie') return [match.Id];

  const episodes = await fetchSeriesEpisodeStubs(transport, apiKey, match.Id, AbortSignal.timeout(10_000));
  if (!episodes) return query.season != null ? [] : [match.Id];
  if (query.season != null) {
    const episodeFilter =
      query.episodes && query.episodes.length > 0 ? new Set(query.episodes) : null;
    return episodes
      .filter(
        (e) =>
          (e.ParentIndexNumber ?? 1) === query.season &&
          (!episodeFilter || episodeFilter.has(e.IndexNumber ?? 0))
      )
      .map((e) => e.Id);
  }
  return [match.Id, ...episodes.map((e) => e.Id)];
}

export async function getMovieAddedInfo(
  transport: JellyfinTransport,
  apiKey: string,
  tmdbId: number
): Promise<MovieAddedInfo | null> {
  const [match] = await findItemsByTmdb(transport, apiKey, {
    tmdbId, itemType: 'Movie', fields: 'ProviderIds,DateCreated', signal: AbortSignal.timeout(10_000),
  });
  if (!match?.Id || !match.DateCreated) return null;
  return { jellyfinId: match.Id, dateCreated: match.DateCreated };
}

export async function getMovieMediaSnapshot(
  transport: JellyfinTransport,
  apiKey: string,
  tmdbId: number
): Promise<MovieMediaSnapshot | null> {
  const [match] = await findItemsByTmdb(transport, apiKey, {
    tmdbId,
    itemType: 'Movie',
    fields: 'ProviderIds,DateCreated,MediaSources',
    signal: AbortSignal.timeout(10_000),
  });
  if (!match?.Id) return null;
  const primarySource = match.MediaSources?.[0];
  return {
    jellyfinId: match.Id,
    dateCreated: match.DateCreated || undefined,
    path: primarySource?.Path || undefined,
    size: primarySource?.Size,
  };
}

export async function setItemDateCreated(
  transport: JellyfinTransport,
  apiKey: string,
  itemId: string,
  dateCreated: string
): Promise<boolean> {
  if (!apiKey || !itemId || !dateCreated.trim()) return false;
  const params = new URLSearchParams({ Ids: itemId, Fields: DATE_CREATED_PRESERVE_FIELDS });
  const getRes = await transport.request(`${transport.baseUrl()}/Items?${params.toString()}`, {
    headers: { Authorization: transport.authHeader(apiKey) },
    signal: AbortSignal.timeout(10_000),
  });
  if (!getRes.ok) return false;
  const data = (await getRes.json()) as { Items?: Record<string, unknown>[] };
  const existing = (data.Items || []).find((i) => i.Id === itemId);
  if (!existing) return false;

  const currentMs =
    typeof existing.DateCreated === 'string' ? Date.parse(existing.DateCreated) : NaN;
  const targetMs = Date.parse(dateCreated);
  if (
    existing.DateCreated === dateCreated ||
    (Number.isFinite(currentMs) && Number.isFinite(targetMs) && currentMs === targetMs)
  ) {
    return true;
  }

  const postRes = await transport.request(
    `${transport.baseUrl()}/Items/${encodeURIComponent(itemId)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: transport.authHeader(apiKey) },
      body: JSON.stringify({ ...existing, DateCreated: dateCreated }),
      signal: AbortSignal.timeout(10_000),
    }
  );
  return postRes.ok;
}

export async function waitForImportedMedia(
  transport: JellyfinTransport,
  apiKey: string,
  query: ImportedMediaQuery,
  signal?: AbortSignal,
  opts: { timeoutMs?: number; pollMs?: number } = {}
): Promise<boolean> {
  if (!apiKey || query.tmdbId <= 0) return false;
  const timeoutMs = opts.timeoutMs ?? 90_000;
  const pollMs = opts.pollMs ?? 2_000;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (signal?.aborted) return false;
    const ready = await hasImportedMedia(transport, apiKey, query, signal).catch(() => false);
    if (ready) return true;
    await sleep(pollMs, signal);
  }
  return false;
}

export async function remoteSearch(
  transport: JellyfinTransport,
  token: string,
  mediaType: 'movie' | 'tv',
  query: { name?: string; tmdbId?: number }
): Promise<RemoteSearchHit[]> {
  const endpoint = mediaType === 'movie' ? 'Movie' : 'Series';
  const res = await transport.request(`${transport.baseUrl()}/Items/RemoteSearch/${endpoint}`, {
    method: 'POST',
    headers: { Authorization: transport.authHeader(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      SearchInfo: {
        Name: query.name?.trim() || undefined,
        ProviderIds: query.tmdbId ? { Tmdb: String(query.tmdbId) } : {},
      },
      IncludeDisabledProviders: false,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) return [];
  const data = (await res.json()) as RemoteSearchHit[];
  return Array.isArray(data) ? data : [];
}
