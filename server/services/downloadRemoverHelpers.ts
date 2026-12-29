import { sleep } from '../utils/sleep.js';
import type { ArrSource } from './arrRequest.js';
import type { QbitClient } from './qbitClient.js';

export const REQUEST_TIMEOUT_MS = 30_000;
/** Searches usually take a few seconds. Some run for minutes, and nobody should wait that long. */
const COMMAND_WAIT_MS = 15_000;
/** One search grabs its torrents within a couple of minutes. Older ones belong to an earlier download. */
const SAME_DOWNLOAD_MS = 2 * 60_000;
const QUEUE_PAGE_SIZE = 1000;

export type ArrRequester = <T = unknown>(
  source: ArrSource,
  path: string,
  opts?: { method?: string; body?: unknown }
) => Promise<T>;

export interface LibraryFile {
  id: number;
  size?: number;
  seasonNumber?: number;
}

export interface ArrTitle {
  id: number;
  title: string;
  tmdbId?: number;
  tvdbId?: number;
  monitored: boolean;
  seasons?: { seasonNumber: number; monitored: boolean; statistics?: { episodeFileCount?: number } }[];
}

export interface HistoryRecord {
  eventType?: string;
  downloadId?: string;
  episodeId?: number;
  date?: string;
  data?: { fileId?: string };
}

export interface QueueRecord {
  id: number;
  seriesId?: number;
  movieId?: number;
  seasonNumber?: number;
  episodeId?: number;
  downloadId?: string;
}

export interface ArrCommand {
  name: string;
  status: string;
  body?: { seriesId?: number; movieIds?: number[] };
}

export interface Scope {
  source: ArrSource;
  media: ArrTitle;
  /** Always empty for movies. */
  seasons: number[];
  /** Only a part of the seasons counts. */
  holds?: (episodeId: number | undefined) => boolean;
}

/** Episodes of one season, null for all of them. */
export interface SeasonEpisodes {
  season: number;
  numbers: number[] | null;
}

export interface EpisodeRecord {
  id: number;
  seasonNumber: number;
  episodeNumber: number;
  episodeFileId: number;
  hasFile?: boolean;
  monitored?: boolean;
}

export interface ScopeTorrents {
  /** Only what is downloading now, with the parts of it that are already added. */
  active: Set<string>;
  all: Set<string>;
  queue: QueueRecord[];
}

export const hashOf = (record: { downloadId?: string }) => record.downloadId?.toLowerCase() ?? '';

export async function readArrQueue(request: ArrRequester, source: ArrSource): Promise<QueueRecord[]> {
  const all: QueueRecord[] = [];
  for (let page = 1; ; page++) {
    const res = await request<{ records?: QueueRecord[]; totalRecords?: number }>(
      source,
      `queue?page=${page}&pageSize=${QUEUE_PAGE_SIZE}`
    );
    const records = res.records ?? [];
    all.push(...records);
    if (records.length === 0) break;
    if (res.totalRecords !== undefined && all.length >= res.totalRecords) break;
    if (res.totalRecords === undefined && records.length < QUEUE_PAGE_SIZE) break;
  }
  return all;
}

export async function readArrHistory(request: ArrRequester, scope: Scope): Promise<HistoryRecord[]> {
  const { id } = scope.media;
  if (scope.source === 'radarr') {
    return request<HistoryRecord[]>('radarr', `history/movie?movieId=${id}`);
  }
  const perSeason = await Promise.all(
    scope.seasons.map((season) =>
      request<HistoryRecord[]>('sonarr', `history/series?seriesId=${id}&seasonNumber=${season}`)
    )
  );
  return perSeason.flat().filter((r) => !scope.holds || scope.holds(r.episodeId));
}

export async function findScopeTorrents(
  request: ArrRequester,
  qbit: QbitClient,
  scope: Scope,
  seenHashes: string[] = []
): Promise<ScopeTorrents> {
  const [history, queueRecords, torrents] = await Promise.all([
    readArrHistory(request, scope),
    readArrQueue(request, scope.source),
    qbit.getTorrents(),
  ]);
  const ownQueue = queueRecords.filter((r) =>
    scope.source === 'radarr'
      ? r.movieId === scope.media.id
      : r.seriesId === scope.media.id &&
        scope.seasons.includes(r.seasonNumber ?? -1) &&
        (!scope.holds || scope.holds(r.episodeId))
  );
  const seen = seenHashes.map((h) => h.toLowerCase());
  const grabs = history.filter((r) => r.eventType === 'grabbed' && r.downloadId);
  // The queue can be a minute late, while the history lists every torrent right away.
  // A torrent that was seen running can be finished by now.
  const running = new Set([
    ...seen,
    ...torrents.filter((t) => t.progress < 1).map((t) => t.hash.toLowerCase()),
    ...ownQueue.map(hashOf),
  ]);
  const matchingDates = grabs
    .filter((r) => running.has(hashOf(r)))
    .map((r) => Date.parse(r.date ?? ''))
    .filter(Number.isFinite);
  const startedAt = matchingDates.length > 0 ? Math.max(...matchingDates) : null;
  const active = grabs.filter((r) => {
    if (running.has(hashOf(r))) return true;
    if (startedAt === null) return false;
    const grabbedAt = Date.parse(r.date ?? '');
    return Number.isFinite(grabbedAt) && Math.abs(grabbedAt - startedAt) <= SAME_DOWNLOAD_MS;
  });
  const hashes = (records: { downloadId?: string }[]) =>
    new Set(records.map(hashOf).filter(Boolean));
  return {
    active: new Set([...seen, ...hashes([...ownQueue, ...active])]),
    all: hashes([...ownQueue, ...grabs]),
    queue: ownQueue,
  };
}

export async function removeQueueEntries(
  request: ArrRequester,
  scope: Scope,
  queue: QueueRecord[],
  { blocklist }: { blocklist: boolean }
): Promise<void> {
  // A season pack has one record per episode. Removing one of them removes the torrent.
  const onePerTorrent = new Map(queue.map((r) => [hashOf(r) || `id-${r.id}`, r.id]));
  if (onePerTorrent.size === 0) return;
  await request(
    scope.source,
    `queue/bulk?removeFromClient=true&blocklist=${blocklist}&skipRedownload=true`,
    { method: 'DELETE', body: { ids: [...onePerTorrent.values()] } }
  );
}

export async function stopScopeMonitoring(request: ArrRequester, scope: Scope): Promise<void> {
  const { source, media } = scope;
  const body =
    source === 'radarr'
      ? { ...media, monitored: false }
      : {
          ...media,
          seasons: (media.seasons ?? []).map((s) =>
            scope.seasons.includes(s.seasonNumber) ? { ...s, monitored: false } : s
          ),
        };
  await request(source, `${source === 'radarr' ? 'movie' : 'series'}/${media.id}`, {
    method: 'PUT',
    body,
  });
  media.monitored = body.monitored;
  media.seasons = body.seasons;
  if (source === 'radarr') return;
  // Sonarr only passes it on to the episodes when the season was monitored before
  const episodes = await listEpisodes(request, scope);
  await unmonitorEpisodes(
    request,
    episodes.filter((e) => e.monitored && scope.seasons.includes(e.seasonNumber)).map((e) => e.id)
  );
}

export function listEpisodes(request: ArrRequester, { media }: Scope): Promise<EpisodeRecord[]> {
  return request('sonarr', `episode?seriesId=${media.id}`);
}

export async function unmonitorEpisodes(request: ArrRequester, episodeIds: number[]): Promise<void> {
  if (episodeIds.length === 0) return;
  await request('sonarr', 'episode/monitor', { method: 'PUT', body: { episodeIds, monitored: false } });
}

/** Something of the series is still to come. Specials do not count. */
export async function isStillWanted(request: ArrRequester, scope: Scope): Promise<boolean> {
  const { source, media } = scope;
  if (source === 'radarr') return false;
  if (media.seasons?.some((s) => s.seasonNumber > 0 && s.monitored)) return true;
  if (!media.monitored) return false;
  const episodes = await listEpisodes(request, scope);
  return episodes.some((e) => e.seasonNumber > 0 && e.monitored && !e.hasFile);
}

/** Sorts the chosen episodes into seasons that end with them and episodes of seasons that go on. */
export function splitChosen(chosen: SeasonEpisodes[], episodes: EpisodeRecord[]) {
  const wholeSeasons: number[] = [];
  const chosenIds = new Set<number>();
  for (const { season, numbers } of chosen) {
    const inSeason = episodes.filter((e) => e.seasonNumber === season);
    const taken = inSeason.filter((e) => !numbers || numbers.includes(e.episodeNumber));
    for (const { id } of taken) chosenIds.add(id);
    const isNeeded = inSeason.some((e) => !taken.includes(e) && (e.hasFile || e.monitored));
    if (!numbers || (taken.length > 0 && !isNeeded)) wholeSeasons.push(season);
  }
  return { wholeSeasons, chosenIds };
}

export async function waitForArrCommands(
  request: ArrRequester,
  source: ArrSource,
  matches: (command: ArrCommand) => boolean
): Promise<void> {
  const deadline = Date.now() + COMMAND_WAIT_MS;
  while (Date.now() < deadline) {
    const commands = await request<ArrCommand[]>(source, 'command');
    const running = commands.some(
      (c) => (c.status === 'queued' || c.status === 'started') && matches(c)
    );
    if (!running) return;
    await sleep(500);
  }
}

export function listScopeLibraryFiles(
  request: ArrRequester,
  { source, media }: Scope
): Promise<LibraryFile[]> {
  return source === 'radarr'
    ? request('radarr', `moviefile?movieId=${media.id}`)
    : request('sonarr', `episodefile?seriesId=${media.id}`);
}

/** Only files that hold nothing but these episodes. */
export async function findExclusiveLibraryFiles(
  request: ArrRequester,
  scope: Scope,
  { episodeIds, except = [] }: { episodeIds: number[] | null; except?: number[] }
): Promise<LibraryFile[]> {
  const files = (await listScopeLibraryFiles(request, scope)).filter((f) => !except.includes(f.id));
  if (scope.source === 'radarr') return files;
  const wanted = new Set(episodeIds);
  const episodes = await listEpisodes(request, scope);
  return files.filter((f) => {
    const inside = episodes.filter((e) => e.episodeFileId === f.id);
    return inside.length > 0 && inside.every((e) => wanted.has(e.id));
  });
}

export async function deleteScopeMedia(request: ArrRequester, { source, media }: Scope): Promise<void> {
  const path =
    source === 'radarr'
      ? `movie/${media.id}?deleteFiles=true&addImportExclusion=false`
      : `series/${media.id}?deleteFiles=true&addImportListExclusion=false`;
  await request(source, path, { method: 'DELETE' });
}
