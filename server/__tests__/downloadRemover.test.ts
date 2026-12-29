import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DownloadRemover } from '../services/downloadRemover.js';
import type { EpisodeRecord, QueueRecord } from '../services/downloadRemoverHelpers.js';
import { JellyfinClient } from '../services/jellyfinClient.js';
import { QbitClient } from '../services/qbitClient.js';
import { SeerrClient } from '../services/seerrClient.js';
import { ServiceKeyLoader } from '../services/serviceKeyLoader.js';

const NOW = '2026-12-11T12:00:00Z';
const LAST_MONTH = '2026-11-11T12:00:00Z';
const series = { tmdbId: 1, format: 'anime-series', title: 'Frieren' };
const season1 = [{ season: 1, numbers: null }];
const movie = { tmdbId: 2, format: 'movie', title: 'Mononoke' };

interface HistoryEntry {
  season?: number;
  episodeId?: number;
  eventType: string;
  downloadId: string;
  date: string;
  data?: { fileId: string };
}

/** Season 1 is installed, season 2 comes as one torrent per episode and its first episode is added. */
function createWorld() {
  return {
    titles: [
      {
        id: 7,
        title: 'Frieren',
        tmdbId: 1,
        monitored: true,
        seasons: [
          { seasonNumber: 1, monitored: true, statistics: { episodeFileCount: 2 } },
          { seasonNumber: 2, monitored: true, statistics: { episodeFileCount: 1 } },
        ],
      },
    ] as { id: number; title: string; tmdbId: number; monitored: boolean; seasons?: object[] }[],
    files: [
      { id: 10, seasonNumber: 1, size: 1010 },
      { id: 11, seasonNumber: 1 },
      { id: 20, seasonNumber: 2 },
    ] as { id: number; seasonNumber: number; size?: number }[],
    /** Episode 1 of season 2 shares its file with episode 2. */
    episodes: [
      { id: 101, seasonNumber: 1, episodeNumber: 1, episodeFileId: 10, hasFile: true },
      { id: 102, seasonNumber: 1, episodeNumber: 2, episodeFileId: 11, hasFile: true },
      { id: 201, seasonNumber: 2, episodeNumber: 1, episodeFileId: 20, hasFile: true },
      { id: 202, seasonNumber: 2, episodeNumber: 2, episodeFileId: 20, hasFile: true },
    ] as EpisodeRecord[],
    unmonitored: [] as number[],
    history: [
      { season: 1, eventType: 'grabbed', downloadId: 'S1', date: LAST_MONTH },
      { season: 1, eventType: 'downloadFolderImported', downloadId: 'S1', date: LAST_MONTH, data: { fileId: '10' } },
      { season: 2, eventType: 'grabbed', downloadId: 'E1', date: NOW },
      { season: 2, eventType: 'downloadFolderImported', downloadId: 'E1', date: NOW, data: { fileId: '20' } },
      { season: 2, eventType: 'grabbed', downloadId: 'E2', date: NOW },
    ] as HistoryEntry[],
    queue: [{ id: 50, seriesId: 7, movieId: 7, seasonNumber: 2, downloadId: 'E2' }] as QueueRecord[],
    commands: [] as { name: string; status: string; body: object }[],
    torrents: ['s1', 'e2'],
    queueRemovals: [] as string[],
    deletedTitles: [] as string[],
  };
}

describe('DownloadRemover', () => {
  let world: ReturnType<typeof createWorld>;
  let remover: DownloadRemover;
  const forgetRequest = vi.fn(async () => undefined);
  const refreshLibrary = vi.fn(async () => undefined);
  let onCommandRead: () => void;

  const fakeArr = async (address: string, init: RequestInit = {}) => {
    const url = new URL(address);
    const path = url.pathname.replace('/api/v3/', '');
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    const method = init.method ?? 'GET';
    const season = url.searchParams.get('seasonNumber');

    if (method === 'PUT' && path === 'episode/monitor') {
      world.unmonitored.push(...body.episodeIds);
      world.episodes = world.episodes.map((e) =>
        body.episodeIds.includes(e.id) ? { ...e, monitored: false } : e
      );
    } else if (method === 'PUT') {
      world.titles = world.titles.map((t) => (path.endsWith(`/${t.id}`) ? body : t));
    } else if (method === 'POST') {
      // Commands finish right away
    } else if (method === 'DELETE' && path === 'queue/bulk') {
      world.queueRemovals.push(url.search);
      world.queue = world.queue.filter((q) => !body.ids.includes(q.id));
    } else if (method === 'DELETE' && path === 'episodefile/bulk') {
      world.files = world.files.filter((f) => !body.episodeFileIds.includes(f.id));
      world.episodes = world.episodes.map((e) =>
        body.episodeFileIds.includes(e.episodeFileId) ? { ...e, episodeFileId: 0, hasFile: false } : e
      );
    } else if (method === 'DELETE' && path.startsWith('moviefile/')) {
      world.files = world.files.filter((f) => !path.endsWith(`/${f.id}`));
    } else if (method === 'DELETE') {
      world.deletedTitles.push(path);
      world.files = [];
    } else if (path === 'series' || path === 'movie') {
      return Response.json(world.titles);
    } else if (path === 'command') {
      onCommandRead();
      return Response.json(world.commands);
    } else if (path === 'queue') {
      const page = Number(url.searchParams.get('page') ?? '1');
      const pageSize = Number(url.searchParams.get('pageSize') ?? '1000');
      const start = (page - 1) * pageSize;
      return Response.json({
        totalRecords: world.queue.length,
        records: world.queue.slice(start, start + pageSize),
      });
    } else if (path === 'episode') {
      return Response.json(world.episodes);
    } else if (path.startsWith('history/')) {
      return Response.json(world.history.filter((h) => !season || h.season === Number(season)));
    } else {
      return Response.json(world.files);
    }
    return Response.json({});
  };

  beforeEach(() => {
    world = createWorld();
    onCommandRead = () => {};
    forgetRequest.mockClear();
    refreshLibrary.mockClear();
    vi.stubGlobal('fetch', vi.fn(fakeArr));
    remover = new DownloadRemover(
      { sonarr: 'http://sonarr', radarr: 'http://radarr' },
      { getKeys: () => ({ sonarr: 'k', radarr: 'k', jellyfin: 'k' }) } as unknown as ServiceKeyLoader,
      {
        getTorrents: async () => world.torrents.map((hash) => ({ hash, progress: hash === 's1' ? 1 : 0.5 })),
        deleteTorrents: async (hashes: string[]) => {
          world.torrents = world.torrents.filter((t) => !hashes.includes(t));
        },
      } as unknown as QbitClient,
      { deleteMediaRecordByTmdb: forgetRequest, getTvdbId: async () => 77 } as unknown as SeerrClient,
      { refreshLibrary } as unknown as JellyfinClient
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  const fileIds = () => world.files.map((f) => f.id);

  it('cancels season 2 with its added episodes and leaves season 1 alone', async () => {
    await remover.cancel(series, { seasons: [2], torrentHashes: [] });
    expect(fileIds()).toEqual([10, 11]);
    expect(world.torrents).toEqual(['s1']);
    expect(world.titles[0].seasons).toMatchObject([{ monitored: true }, { monitored: false }]);
    expect(world.deletedTitles).toEqual([]);
    expect(forgetRequest).not.toHaveBeenCalled();
    expect(refreshLibrary).toHaveBeenCalled();
  });

  it('waits for keys that are still being looked up', async () => {
    const late = { sonarr: 'late', radarr: 'late', jellyfin: 'late' };
    const slow = new DownloadRemover(
      { sonarr: 'http://sonarr', radarr: 'http://radarr' },
      {
        getKeys: () => ({ sonarr: '', radarr: '', jellyfin: '' }),
        ensureKeys: async () => late,
      } as unknown as ServiceKeyLoader,
      { getTorrents: async () => [], deleteTorrents: async () => {} } as unknown as QbitClient,
      { deleteMediaRecordByTmdb: forgetRequest, getTvdbId: async () => 77 } as unknown as SeerrClient,
      { refreshLibrary } as unknown as JellyfinClient
    );
    await slow.cancel(series, { seasons: [2], torrentHashes: [] });
    expect(fileIds()).toEqual([10, 11]);
    expect(refreshLibrary).toHaveBeenCalledWith('late');
  });

  it('keeps episodes of the same season that came from an earlier download', async () => {
    world.files.push({ id: 21, seasonNumber: 2 });
    world.history.push(
      { season: 2, eventType: 'grabbed', downloadId: 'OLD', date: LAST_MONTH },
      { season: 2, eventType: 'downloadFolderImported', downloadId: 'OLD', date: LAST_MONTH, data: { fileId: '21' } }
    );
    await remover.cancel(series, { seasons: [2], torrentHashes: [] });
    expect(fileIds()).toEqual([10, 11, 21]);
  });

  it('removes a download that finished right before the click', async () => {
    world.queue = [];
    world.torrents = ['s1'];
    world.files.push({ id: 22, seasonNumber: 2 });
    world.history.push({ ...world.history[3], downloadId: 'E2', data: { fileId: '22' } });
    await remover.cancel(series, { seasons: [2], torrentHashes: ['E2'] });
    // Episode 1 came with another torrent
    expect(fileIds()).toEqual([10, 11, 20]);
  });

  it('does not touch an installed season while only a search is running', async () => {
    await remover.cancel(series, { seasons: [1], torrentHashes: [] });
    expect(fileIds()).toEqual([10, 11, 20]);
    expect(world.torrents).toEqual(['s1', 'e2']);
  });

  it('waits for a running search and removes the torrent it still starts', async () => {
    world.files = [];
    world.history = [];
    world.queue = [];
    world.torrents = [];
    world.titles[0].seasons = [{ seasonNumber: 1, monitored: true }];
    world.commands = [
      { name: 'SeasonSearch', status: 'started', body: { seriesId: 7 } },
      { name: 'SeasonSearch', status: 'started', body: { seriesId: 8 } },
    ];
    let reads = 0;
    onCommandRead = () => {
      if (++reads < 2) return;
      world.commands[0].status = 'completed';
      world.history = [{ season: 1, eventType: 'grabbed', downloadId: 'LATE', date: NOW }];
      world.torrents = ['late'];
    };
    await remover.cancel(series, { seasons: [], torrentHashes: [] });
    expect(world.torrents).toEqual([]);
    expect(world.deletedTitles).toHaveLength(1);
    expect(forgetRequest).toHaveBeenCalledWith(1, 'tv');
  });

  it('removes an episode that is added while the torrents are being deleted', async () => {
    world.torrents.push('e1');
    const late = { ...world.history[3], downloadId: 'E2', data: { fileId: '22' } };
    const { queue } = world;
    world.queue = new Proxy(queue, {
      get: (target, key, receiver) => {
        if (key === 'filter' && !world.history.includes(late)) {
          world.history.push(late);
          world.files.push({ id: 22, seasonNumber: 2 });
        }
        return Reflect.get(target, key, receiver);
      },
    });
    await remover.cancel(series, { seasons: [2], torrentHashes: [] });
    expect(fileIds()).toEqual([10, 11]);
  });

  it('cancels a movie and forgets it when nothing is left', async () => {
    world.titles = [{ id: 7, title: 'Mononoke', tmdbId: 2, monitored: true }];
    world.files = [];
    await remover.cancel(movie, { seasons: [], torrentHashes: [] });
    expect(world.torrents).toEqual(['s1']);
    expect(world.deletedTitles).toEqual(['movie/7']);
    expect(forgetRequest).toHaveBeenCalledWith(2, 'movie');
  });

  it('makes room for another release of the same season only', async () => {
    await remover.clear(series, { seasons: [2], torrentHashes: ['E2'] });
    expect(world.queueRemovals[0]).toContain('blocklist=true');
    expect(world.torrents).toEqual(['s1']);
    expect(fileIds()).toEqual([10, 11, 20]);
  });

  it('deletes only what a download of this app added, with its shared copy', async () => {
    const dropCopies = vi.fn(async () => undefined);
    remover.setCopyRemover(dropCopies);
    const own = { arrId: 7, season: 1, episodeIds: [101], libraryFileIds: [10] };
    await remover.cancelOwn(series, own);
    expect(fileIds()).toEqual([11, 20]);
    expect(dropCopies).toHaveBeenCalledWith([1010]);
    expect(world.unmonitored).toEqual([101]);
    expect(world.torrents).toEqual(['s1', 'e2']);
    expect(world.titles[0].seasons).toMatchObject([{ monitored: true }, { monitored: true }]);

    await remover.cancelOwn(series, { ...own, episodeIds: null, libraryFileIds: [11] });
    expect(world.titles[0].seasons).toMatchObject([{ monitored: false }, { monitored: true }]);
    expect(fileIds()).toEqual([20]);
  });

  it('deletes the files that are replaced, but none that holds another episode too', async () => {
    await remover.deleteFiles(series, { episodeIds: [101, 102, 201], except: [11] });
    expect(fileIds()).toEqual([11, 20]);
    expect(await remover.measureFiles(series, { episodeIds: [101] })).toBe(0);
    await remover.deleteFiles(series, { episodeIds: [201, 202] });
    expect(fileIds()).toEqual([11]);
  });

  it('finds a series that Sonarr only knows by its TVDB number', async () => {
    Object.assign(world.titles[0], { tmdbId: 0, tvdbId: 77 });
    await remover.deleteTitle(series);
    expect(world.deletedTitles).toEqual(['series/7']);
  });

  it('deletes one season with its torrents and stops monitoring it', async () => {
    await remover.deleteEpisodes(series, season1);
    expect(fileIds()).toEqual([20]);
    expect(world.torrents).toEqual(['e2']);
    expect(world.titles[0].seasons).toMatchObject([{ monitored: false }, { monitored: true }]);
    expect(world.deletedTitles).toEqual([]);
  });

  describe('with some episodes of a season', () => {
    const first = [{ season: 1, numbers: [1] }];
    const seasonsAre = (...monitored: boolean[]) =>
      expect(world.titles[0].seasons).toMatchObject(monitored.map((m) => ({ monitored: m })));

    it('deletes only their files and leaves the rest of the season', async () => {
      await remover.deleteEpisodes(series, first);
      expect(fileIds()).toEqual([11, 20]);
      expect(world.unmonitored).toEqual([101]);
      seasonsAre(true, true);
      expect(world.deletedTitles).toEqual([]);
    });

    it('keeps a file that another episode needs, until that one goes too', async () => {
      await remover.deleteEpisodes(series, [{ season: 2, numbers: [1] }]);
      expect(fileIds()).toEqual([10, 11, 20]);
      await remover.deleteEpisodes(series, [{ season: 2, numbers: [1, 2] }]);
      expect(fileIds()).toEqual([10, 11]);
    });

    it('ends the season and the series with the last episodes, not before', async () => {
      await remover.deleteEpisodes(series, [{ season: 2, numbers: null }, ...first]);
      expect(fileIds()).toEqual([11]);
      seasonsAre(true, false);
      expect(world.deletedTitles).toEqual([]);
      await remover.deleteEpisodes(series, [{ season: 1, numbers: [2] }]);
      expect(world.deletedTitles).toEqual(['series/7']);
      expect(forgetRequest).toHaveBeenCalledWith(1, 'tv');
    });

    it('keeps the series while one of its other episodes is still to come', async () => {
      const [one, two] = world.episodes;
      world.files = world.files.slice(0, 2);
      world.episodes = [one, two, { ...two, id: 103, episodeNumber: 3, episodeFileId: 0, hasFile: false, monitored: true }];
      world.titles[0].seasons = [{ seasonNumber: 1, monitored: false }];
      await remover.deleteEpisodes(series, [{ season: 1, numbers: [1, 2] }]);
      expect(fileIds()).toEqual([]);
      expect(world.deletedTitles).toEqual([]);

      // Sonarr would go on looking for it, because its season was not monitored before
      await remover.deleteEpisodes(series, season1);
      expect(world.unmonitored).toContain(103);
      expect(world.deletedTitles).toEqual(['series/7']);
    });

    it('stops their own torrents, but not one that other episodes wait for', async () => {
      world.history = [
        { season: 2, episodeId: 201, eventType: 'grabbed', downloadId: 'ONE', date: NOW },
        ...[201, 202].map((episodeId) => ({
          season: 2, episodeId, eventType: 'grabbed', downloadId: 'PACK', date: NOW,
        })),
      ];
      world.torrents = ['one', 'pack'];
      world.queue = [
        { id: 50, seriesId: 7, movieId: 7, seasonNumber: 2, episodeId: 201, downloadId: 'PACK' },
        { id: 51, seriesId: 7, movieId: 7, seasonNumber: 2, episodeId: 202, downloadId: 'PACK' },
        { id: 52, seriesId: 7, movieId: 7, seasonNumber: 2, episodeId: 201, downloadId: 'ONE' },
      ];
      await remover.deleteEpisodes(series, [{ season: 2, numbers: [1] }]);
      expect(world.torrents).toEqual(['pack']);
      expect(world.queue.map((q) => q.id)).toEqual([50, 51]);
    });
  });

  it('deletes a title with all its torrents', async () => {
    await remover.deleteTitle(series);
    expect(world.torrents).toEqual([]);
    expect(world.deletedTitles).toEqual(['series/7']);
    expect(forgetRequest).toHaveBeenCalledWith(1, 'tv');
  });

  it('says so when nothing was deleted', async () => {
    world.titles = [];
    await expect(remover.deleteTitle(series)).rejects.toThrow('not in Sonarr');
    expect(forgetRequest).not.toHaveBeenCalled();
  });

  it('reports a failure instead of success', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) =>
        init?.method === 'DELETE' ? new Response('locked', { status: 500 }) : fakeArr(url, init)
      )
    );
    await expect(remover.deleteEpisodes(series, season1)).rejects.toThrow('500');
    await expect(remover.cancel(series, { seasons: [2], torrentHashes: [] })).rejects.toThrow('500');
  });

  it('does not delete an unrelated imported episode grabbed 10 minutes earlier', async () => {
    const tenMinAgo = new Date(Date.parse(NOW) - 10 * 60_000).toISOString();
    world.history[2] = { ...world.history[2], date: tenMinAgo };
    world.history[3] = { ...world.history[3], date: tenMinAgo };
    await remover.cancel(series, { seasons: [2], torrentHashes: ['E2'] });
    expect(fileIds()).toEqual([10, 11, 20]);
  });

  it('does not match a title by string when tmdbId is 0', async () => {
    await remover.cancel({ tmdbId: 0, format: 'anime-series', title: 'Frieren' }, { seasons: [2], torrentHashes: [] });
    expect(fileIds()).toEqual([10, 11, 20]);
    expect(forgetRequest).not.toHaveBeenCalled();
  });

  it('protects a multi-season pack torrent still used by another season', async () => {
    world.history.push(
      { season: 1, eventType: 'grabbed', downloadId: 'PACK', date: LAST_MONTH },
      { season: 2, eventType: 'grabbed', downloadId: 'PACK', date: LAST_MONTH }
    );
    world.torrents.push('pack');
    world.queue.push({ id: 51, seriesId: 7, movieId: 7, seasonNumber: 1, downloadId: 'PACK' });
    await remover.deleteEpisodes(series, season1);
    expect(world.torrents).toContain('pack');
    expect(world.torrents).not.toContain('s1');
    expect(world.queue.some((q) => q.downloadId === 'PACK')).toBe(true);
  });

  it('paginates queue beyond 1000 records', async () => {
    world.queue = [
      ...Array.from({ length: 1000 }, (_, i) => ({
        id: 100 + i,
        seriesId: 999,
        movieId: 999,
        seasonNumber: 1,
        downloadId: `OTHER-${i}`,
      })),
      { id: 1200, seriesId: 7, movieId: 7, seasonNumber: 2, downloadId: 'E2' },
    ];
    await remover.cancel(series, { seasons: [2], torrentHashes: [] });
    expect(world.queue.some((q) => q.id === 1200)).toBe(false);
    expect(world.torrents).toEqual(['s1']);
  });

  it('keeps the series and Seerr request when another active download references the title', async () => {
    const protectedRemover = new DownloadRemover(
      { sonarr: 'http://sonarr', radarr: 'http://radarr' },
      { getKeys: () => ({ sonarr: 'k', radarr: 'k', jellyfin: 'k' }) } as unknown as ServiceKeyLoader,
      {
        getTorrents: async () => world.torrents.map((hash) => ({ hash, progress: 0.5 })),
        deleteTorrents: async (hashes: string[]) => {
          world.torrents = world.torrents.filter((t) => !hashes.includes(t));
        },
      } as unknown as QbitClient,
      { deleteMediaRecordByTmdb: forgetRequest, getTvdbId: async () => null } as unknown as SeerrClient,
      { refreshLibrary } as unknown as JellyfinClient
    );
    protectedRemover.setActiveDownloadChecker((t) => t.tmdbId === series.tmdbId);

    world.files = [];
    world.titles[0].seasons = [{ seasonNumber: 1, monitored: true }];
    await protectedRemover.deleteEpisodes(series, season1);
    expect(world.deletedTitles).toEqual([]);
    expect(forgetRequest).not.toHaveBeenCalled();

    world.titles[0].seasons = [{ seasonNumber: 1, monitored: true }];
    await protectedRemover.cancel(series, { seasons: [1], torrentHashes: [] });
    expect(world.deletedTitles).toEqual([]);
    expect(forgetRequest).not.toHaveBeenCalled();

    world.titles = [];
    await protectedRemover.cancel(series, { seasons: [1], torrentHashes: [] });
    expect(forgetRequest).not.toHaveBeenCalled();
  });
});
