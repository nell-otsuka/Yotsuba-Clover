import { RefusedError } from '../arrRequest.js';
import type { ArrSource } from '../arrRequest.js';
import type { JoinedSeasons } from '../joinedSeasons.js';
import type { ArrTitles } from './arrTitles.js';
import type { DownloadManager } from './downloadManager.js';
import {
  buildOwnDownloadView,
  buildQueuedDownloadView,
  describeMedia,
  groupImports,
  secondsSince,
  toMB,
} from './downloadOverviewHelpers.js';
import type {
  ArrMedia,
  DownloadView,
  HistoryRecord,
  QueueRecord,
  RecentImport,
} from './downloadOverviewHelpers.js';

export type { DownloadView, RecentImport };

const IMPORTED_EVENT = 3;
const RECENT_COUNT = 8;
const SERVICE_NAMES: Record<ArrSource, string> = { sonarr: 'Sonarr', radarr: 'Radarr' };
const OTHERS_TIMEOUT_MS = 5_000;

export interface DownloadOverview {
  downloads: DownloadView[];
  speedMBs: number | null;
  freeGB: number | null;
  /** Services that do not answer, so that their part of the list is missing or old. */
  unreachable: string[];
}

interface CommandRecord {
  id: number;
  name: string;
  status: string;
  queued?: string;
  body?: { seriesId?: number; seasonNumber?: number; movieIds?: number[]; episodeIds?: number[] };
}

export type JoinedReader = (target: {
  entryId?: number;
  tmdbId: number;
  format: string;
  season: number | null;
  episodes?: number[];
}) => JoinedSeasons | undefined;

/** Puts downloads of this app and those of Sonarr and Radarr into one list. */
export class DownloadOverviewReader {
  /** The page asks every few seconds, so it shows what was there last when a service is slow. */
  private readonly lastOthers = new Map<ArrSource, DownloadView[]>();

  constructor(
    private readonly manager: DownloadManager,
    private readonly titles: ArrTitles,
    private readonly readJoined?: JoinedReader
  ) {}

  private attachJoined(view: DownloadView): DownloadView {
    const joined = this.readJoined?.({
      entryId: view.entryId,
      tmdbId: view.tmdbId,
      format: view.format,
      season: view.season,
      episodes: view.episodes.map((e) => e.number),
    });
    return joined ? { ...view, joined } : view;
  }

  async read(): Promise<DownloadOverview> {
    const unreachable: string[] = [];
    const others = await Promise.all(
      this.titles.sources.map((source) =>
        this.readOthers(source)
          .then((views) => {
            this.lastOthers.set(source, views);
            return views;
          })
          .catch(() => {
            unreachable.push(SERVICE_NAMES[source]);
            return this.lastOthers.get(source) ?? [];
          })
      )
    );
    if (!this.manager.isTorrentClientAnswering) unreachable.push('qBittorrent');
    const own = this.manager.list().map((r) => buildOwnDownloadView(r, this.manager));
    const torrents = this.manager.getTorrents();
    return {
      downloads: [...own, ...others.flat()].map((view) => this.attachJoined(view)),
      speedMBs: this.manager.isTorrentClientAnswering
        ? toMB(torrents.reduce((sum, t) => sum + t.dlspeed, 0))
        : null,
      freeGB: this.manager.freeGB(),
      unreachable,
    };
  }

  /** The latest additions to the library, one entry for each season or movie. */
  async readRecent(): Promise<RecentImport[]> {
    if (this.titles.sources.length === 0) return [];
    const lists = await Promise.allSettled(
      this.titles.sources.map(async (source) => {
        const include = source === 'sonarr' ? 'includeSeries=true&includeEpisode=true' : 'includeMovie=true';
        const { records = [] } = await this.titles.request<{ records?: HistoryRecord[] }>(
          source,
          `history?page=1&pageSize=200&sortKey=date&sortDirection=descending&eventType=${IMPORTED_EVENT}&${include}`
        );
        return groupImports(source, records);
      })
    );
    const [failed] = lists.flatMap((l) => (l.status === 'rejected' ? [l.reason] : []));
    if (lists.every((l) => l.status === 'rejected')) throw failed;
    return lists
      .flatMap((l) => (l.status === 'fulfilled' ? l.value : []))
      .sort((a, b) => Date.parse(b.addedAt) - Date.parse(a.addedAt))
      .slice(0, RECENT_COUNT);
  }

  private async readOthers(source: ArrSource): Promise<DownloadView[]> {
    const include = source === 'sonarr' ? 'includeSeries=true&includeEpisode=true' : 'includeMovie=true';
    const [queue, commands] = await Promise.all([
      this.titles.request<{ records?: QueueRecord[] }>(source, `queue?pageSize=1000&${include}`, {
        timeoutMs: OTHERS_TIMEOUT_MS,
      }),
      this.titles.request<CommandRecord[]>(source, 'command', { timeoutMs: OTHERS_TIMEOUT_MS }),
    ]);
    const own = this.manager.ownHashes();
    const groups = new Map<string, QueueRecord[]>();
    for (const entry of queue.records ?? []) {
      const hash = entry.downloadId?.toLowerCase();
      if (hash && own.has(hash)) continue;
      const key = `${hash ?? entry.id}-${entry.seasonNumber ?? ''}`;
      groups.set(key, [...(groups.get(key) ?? []), entry]);
    }
    const torrents = this.manager.getTorrents();
    const downloading = [...groups].flatMap(([key, entries]) => {
      const view = buildQueuedDownloadView(source, key, entries, torrents);
      return view ? [view] : [];
    });
    const searching = await Promise.all(
      commands
        .filter((c) => c.status === 'started' && /^(?:Season|Movies|Episode)Search$/.test(c.name))
        .map((c) => this.describeSearch(source, c))
    );
    return [...downloading, ...searching.flatMap((view) => view ?? [])];
  }

  private async describeSearch(
    source: ArrSource,
    { id, body, queued }: CommandRecord
  ): Promise<DownloadView | null> {
    const fetchOptional = async <T>(path: string): Promise<T | undefined> => {
      try {
        return await this.titles.request<T>(source, path);
      } catch (err) {
        if (err instanceof RefusedError && err.status === 404) return undefined;
        throw err;
      }
    };
    const arrId = source === 'sonarr' ? body?.seriesId : body?.movieIds?.[0];
    const episode = body?.episodeIds?.length
      ? await fetchOptional<{ seasonNumber: number; episodeNumber: number; series?: ArrMedia }>(
          `episode/${body.episodeIds[0]}`
        )
      : undefined;
    const media =
      episode?.series ??
      (arrId
        ? await fetchOptional<ArrMedia>(`${source === 'sonarr' ? 'series' : 'movie'}/${arrId}`)
        : undefined);
    if (!media?.tmdbId || media.tmdbId <= 0) return null;
    return {
      ...describeMedia(source, media),
      id: `${source}-search-${id}`,
      startedBy: source,
      season: body?.seasonNumber ?? episode?.seasonNumber ?? null,
      step: 'searching',
      elapsedSeconds: queued ? secondsSince(Date.parse(queued)) : undefined,
      isStuck: false,
      releaseCount: 0,
      episodes: episode ? [{ number: episode.episodeNumber }] : [],
      torrentHashes: [],
    };
  }
}
