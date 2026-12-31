import { readDiskSpace } from '../utils/diskSpace.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RefusedError, UnreachableError } from '../services/arrRequest.js';
import { ArrTitles } from '../services/downloads/arrTitles.js';
import { AlreadyRunningError, DownloadManager } from '../services/downloads/downloadManager.js';
import { DownloadOverviewReader } from '../services/downloads/downloadOverview.js';
import { Release } from '../services/downloads/releaseReader.js';
import { DownloadStore } from '../store/downloadStore.js';
import { createInfo, createRelease } from './helpers/downloads.js';

// The real disk of the computer that runs the tests must not decide which release fits
vi.mock('../utils/diskSpace.js', () => ({
  readDiskSpace: () => ({ freeBytes: 500 * 1024 ** 3, totalBytes: 1000 * 1024 ** 3 }),
}));

type ManagerDeps = ConstructorParameters<typeof DownloadManager>[0];

const target = { tmdbId: 46195, format: 'anime-series', title: 'Monogatari' };
const MB = 1024 ** 2;
const pick = (releaseId: string, episodes: number[] | null = null) => [{ releaseId, episodes }];
const episode = (name: string, number: number) => `R/${name} - 0${number}.mkv`;
const season1 = [1, 2, 3].map((n) => episode('Bakemonogatari', n));
const season2 = [1, 2].map((n) => episode('Nisemonogatari', n));

describe('DownloadManager', () => {
  let dir: string;
  let releases: Release[];
  /** Files inside each release. */
  let contents: Record<string, string[]>;
  let info = createInfo();
  let torrents: Map<string, { progress: number; dlspeed: number; state: string; wanted: Set<number>; tags?: string }>;
  let isQbitDown: boolean;
  let isQbitRemoved: boolean;
  let manager: DownloadManager;
  const importFiles = vi.fn();
  const removerCancel = vi.fn();
  const deleteFiles = vi.fn();
  const measureFiles = vi.fn();
  const clearOther = vi.fn();
  const setActiveDownloadChecker = vi.fn();
  const inspect = vi.fn();
  const followSubtitles = vi.fn();
  const followUpcoming = vi.fn();
  const stopFollowing = vi.fn();
  const waitForLibrary = vi.fn();
  const getMovieSnapshot = vi.fn();
  const getReplacedItemIds = vi.fn();
  const onItemsReplaced = vi.fn();
  const addMovie = vi.fn();
  const removeUnused = vi.fn();
  const deleteTorrentsImpl = vi.fn();
  const getFilesImpl = vi.fn();
  const setWantedImpl = vi.fn();
  const startImpl = vi.fn();
  const parse = vi.fn(async () => ({}));
  const arrRequest = vi.fn();

  let keepsSeeding = false;
  let fileBytes = 300 * MB;

  const createManager = () => {
    const titles = { parse, removeUnused, addMovie, request: arrRequest } as unknown as ArrTitles;
    const search = async () => ({
      releases,
      sites: [{ name: 'Nyaa', state: 'done' }],
      finished: true,
      info,
    });
    const listFiles = (hash: string) =>
      contents[hash].map((name, index) => ({
        index,
        name,
        size: fileBytes,
        progress: torrents.get(hash)?.progress ?? 0,
        priority: 1,
      }));
      const deps = {
      store: new DownloadStore(dir),
      titles,
      search: {
        search,
        describe: async () => info,
        findRelease: (id: string) => releases.find((r) => r.id === id),
        findResult: (id: string) =>
          releases.some((r) => r.id === id) ? { infoHash: id } : undefined,
      },
      inspector: {
        inspect: async (result: { infoHash: string }, opts: unknown) => {
          await inspect(result, opts);
          const hash = result.infoHash;
          if (!torrents.has(hash)) {
            torrents.set(hash, { progress: 0, dlspeed: 0, state: 'metaDL', wanted: new Set() });
          }
          return { hash, files: listFiles(hash) };
        },
      },
      importer: { findSaveFolder: async () => '/data', import: importFiles, followUpcoming, stopFollowing },
      remover: {
        cancelOwn: removerCancel,
        deleteFiles,
        measureFiles,
        clear: clearOther,
        setActiveDownloadChecker,
      },
      qbit: {
        get isOn() {
          return !isQbitRemoved;
        },
        getTorrents: async () => {
          if (isQbitDown) throw new UnreachableError('qBittorrent does not answer');
          return [...torrents].map(([hash, t]) => ({
            hash,
            ...t,
            amount_left: 0,
            category: 'yotsuba',
            tags: t.tags ?? '',
            num_seeds: 4,
            num_complete: 90,
            eta: 60,
            size: 900 * MB,
          }));
        },
        getFiles: async (hash: string) => {
          await getFilesImpl(hash);
          return listFiles(hash);
        },
        setWanted: async (hash: string, indexes: number[], wanted: boolean) => {
          await setWantedImpl(hash, indexes, wanted);
          indexes.forEach((i) =>
            wanted ? torrents.get(hash)!.wanted.add(i) : torrents.get(hash)!.wanted.delete(i)
          );
        },
        start: async (hash: string) => {
          await startImpl(hash);
          torrents.get(hash)!.state = 'downloading';
        },
        stop: async () => undefined,
        setForced: async () => undefined,
        addTag: async (hash: string, tag: string) => {
          torrents.get(hash)!.tags = `${torrents.get(hash)!.tags ?? ''},${tag}`;
        },
        deleteTags: async (tags: string[]) => {
          for (const t of torrents.values()) {
            t.tags = (t.tags ?? '').split(',').filter((tag) => !tags.includes(tag)).join(',');
          }
        },
        deleteTorrents: async (hashes: string[]) => {
          await deleteTorrentsImpl(hashes);
          hashes.forEach((h) => torrents.delete(h));
        },
      },
      getSubtitles: () => ({ follow: followSubtitles }),
      readSpace: () => readDiskSpace(dir),
      getQuality: () => 1080,
      keepsSeeding: () => keepsSeeding,
      getMinSeeders: async () => 3,
      refreshLibrary: async () => undefined,
      waitForLibrary,
      getMovieSnapshot,
      getReplacedItemIds,
      onItemsReplaced,
    };
    return new DownloadManager(deps as unknown as ManagerDeps);
  };

  const record = (season = 1) => manager.list().find((r) => r.season === season)!;
  const reach = (step: string, season = 1) =>
    vi.waitFor(() => expect(record(season).step).toBe(step), { timeout: 2000, interval: 5 });
  /** Lets the watcher look at qBittorrent once. */
  const look = () => (manager as unknown as { watch(): Promise<void> }).watch();
  const finish = async (hash: string) => {
    Object.assign(torrents.get(hash)!, { progress: 1, dlspeed: 0, state: 'stalledUP' });
    await look();
  };

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-downloads-'));
    info = createInfo();
    releases = [createRelease({ id: 'good' })];
    contents = { good: season1, second: season1, big: [...season1, ...season2] };
    torrents = new Map();
    isQbitDown = false;
    isQbitRemoved = false;
    keepsSeeding = false;
    fileBytes = 300 * MB;
    importFiles.mockReset().mockResolvedValue([1, 2, 3]);
    removerCancel.mockReset().mockResolvedValue(undefined);
    deleteFiles.mockReset().mockResolvedValue(undefined);
    measureFiles.mockReset().mockResolvedValue(0);
    clearOther.mockReset().mockResolvedValue(undefined);
    setActiveDownloadChecker.mockReset();
    inspect.mockReset().mockResolvedValue(undefined);
    followSubtitles.mockReset().mockResolvedValue(true);
    followUpcoming.mockReset().mockResolvedValue(false);
    stopFollowing.mockReset().mockResolvedValue(undefined);
    waitForLibrary.mockReset().mockResolvedValue(undefined);
    getMovieSnapshot.mockReset().mockResolvedValue(null);
    getReplacedItemIds.mockReset().mockResolvedValue([]);
    onItemsReplaced.mockReset();
    addMovie.mockReset().mockResolvedValue(99);
    removeUnused.mockReset().mockResolvedValue(undefined);
    deleteTorrentsImpl.mockReset().mockResolvedValue(undefined);
    getFilesImpl.mockReset().mockResolvedValue(undefined);
    setWantedImpl.mockReset().mockResolvedValue(undefined);
    startImpl.mockReset().mockResolvedValue(undefined);
    arrRequest.mockReset().mockImplementation(async (_source: string, url: string) =>
      url.startsWith('queue') ? { records: [] } : []
    );
    manager = createManager();
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('goes from the search to the library, one step after the other', async () => {
    await manager.start(target, 1, pick('good'));
    expect(record().step).toBe('checking');
    await reach('waiting');

    Object.assign(torrents.get('good')!, { progress: 0.5, dlspeed: 2 * MB });
    await look();
    expect(record().step).toBe('downloading');

    await finish('good');
    await reach('ready');
    expect(importFiles).toHaveBeenCalledTimes(1);
    expect(waitForLibrary).toHaveBeenCalledTimes(1);
    expect(torrents.size).toBe(0);
    await vi.waitFor(() => expect(record().subtitles).toBe('found'));
  });

  it('leaves a finished torrent in qBittorrent when it should keep seeding', async () => {
    keepsSeeding = true;
    await manager.start(target, 1, pick('good'));
    await reach('waiting');
    const { ownerTag } = (manager as unknown as { deps: ManagerDeps }).deps.store;
    torrents.get('good')!.tags = `${ownerTag}-1a2b3c4d`;
    startImpl.mockClear();
    await finish('good');
    await reach('ready');

    expect(importFiles.mock.calls[0][4]).toMatchObject({ keepFiles: true });
    expect(torrents.get('good')!.tags).toBe(`seeding-${ownerTag}`);
    expect(startImpl).toHaveBeenCalledWith('good');

    // Not even once nothing here needs it any more
    manager = createManager();
    await look();
    expect(torrents.has('good')).toBe(true);
    expect(deleteTorrentsImpl).not.toHaveBeenCalled();
  });

  it('stays in importing until Jellyfin finishes indexing the imported files', async () => {
    let releaseScan!: () => void;
    waitForLibrary.mockImplementation(
      () => new Promise<void>((resolve) => {
        releaseScan = resolve;
      })
    );

    await manager.start(target, 1, pick('good'));
    await reach('waiting');
    await finish('good');
    await vi.waitFor(() => expect(waitForLibrary).toHaveBeenCalledTimes(1));
    expect(record().step).toBe('importing');

    releaseScan();
    await reach('ready');
  });

  it('deletes the old files once the new release is checked, and only then downloads', async () => {
    const order: string[] = [];
    inspect.mockImplementation(async () => void order.push('check'));
    deleteFiles.mockImplementation(async () => void order.push('delete'));
    startImpl.mockImplementation(async () => void order.push('download'));
    getReplacedItemIds.mockImplementation(async () => {
      order.push('lookup');
      return ['ep-1', 'ep-2', 'ep-3'];
    });
    onItemsReplaced.mockImplementation(() => {
      order.push('clear');
    });
    importFiles.mockRejectedValueOnce(new Error('Sonarr offline'));

    await manager.start(target, 1, pick('good'), { replacing: true });
    expect(manager.isReplacing('tv', target.tmdbId)).toBe(true);
    expect(manager.isReplacing('movie', target.tmdbId)).toBe(false);
    await reach('waiting');
    expect(order).toEqual(['check', 'lookup', 'delete', 'clear', 'download']);
    expect(deleteFiles).toHaveBeenCalledWith(target, {
      arrId: 7,
      episodeIds: [1001, 1002, 1003],
      except: [],
    });
    await finish('good');
    await reach('failed');
    expect(manager.isReplacing('tv', target.tmdbId)).toBe(false);

    await manager.retry(record().id);
    await look();
    await reach('ready');
    expect(deleteFiles).toHaveBeenCalledTimes(1);
    expect(getReplacedItemIds).toHaveBeenLastCalledWith({
      tmdbId: target.tmdbId,
      mediaType: 'tv',
      season: 1,
      episodes: [1, 2, 3],
    });
    expect(onItemsReplaced).toHaveBeenCalledWith(['ep-1', 'ep-2', 'ep-3']);
  });

  it('deletes nothing for a release that turns out to be wrong or too big', async () => {
    contents.good = ['R/Something Else.mkv'];
    await manager.start(target, 1, pick('good'), { replacing: true });
    await reach('failed');
    expect(deleteFiles).not.toHaveBeenCalled();
    expect(startImpl).not.toHaveBeenCalled();
  });

  it('counts the space of the files that go', async () => {
    const huge = 400 * 1024 ** 3;
    getFilesImpl.mockResolvedValue(undefined);
    fileBytes = huge;
    await manager.start(target, 1, pick('good'), { replacing: true });
    await reach('failed');
    expect(record().reason).toContain('needs 1200 GB, 500 GB is free');
    expect(deleteFiles).not.toHaveBeenCalled();

    measureFiles.mockResolvedValue(3 * huge);
    await manager.retry(record().id);
    await reach('waiting');
    expect(deleteFiles).toHaveBeenCalledTimes(1);
  });

  it('ends the running download for another release, with what it installed', async () => {
    const [first, second] = [1, 2].map((n) => ({ releaseId: `ep${n}`, episodes: [n] }));
    releases = [
      createRelease({ id: 'good' }),
      ...[1, 2].map((n) => createRelease({ id: `ep${n}`, episodes: [n] })),
    ];
    contents = { good: season1, ep1: [season1[0]], ep2: [season1[1]] };
    await manager.start(target, 1, [first, second]);
    await reach('waiting');
    await finish('ep1');
    await reach('downloading');

    await expect(manager.start(target, 1, pick('good'))).rejects.toThrow(AlreadyRunningError);
    const endsOthers = [{ seasons: [1], torrentHashes: ['abc'] }];
    await manager.start(target, 1, pick('good'), { replace: true, endsOthers });
    await vi.waitFor(() => expect(manager.list()).toHaveLength(1));
    await reach('waiting');
    expect([...torrents.keys()]).toEqual(['good']);
    expect(clearOther).toHaveBeenCalledWith(target, endsOthers[0]);
    expect(deleteFiles).toHaveBeenCalledWith(
      target,
      expect.objectContaining({ episodeIds: [1001, 1002, 1003] })
    );
  });

  it('keeps the running download when the other release is no good', async () => {
    releases.push(createRelease({ id: 'second' }));
    contents.second = ['R/Something Else.mkv'];
    await manager.start(target, 1, pick('good'));
    await reach('waiting');
    await manager.start(target, 1, pick('second'), { replace: true });
    await vi.waitFor(() =>
      expect(manager.list().map((r) => r.step).sort()).toEqual(['failed', 'waiting'])
    );
    expect(torrents.has('good')).toBe(true);
  });

  it('takes one episode out of a pack and lets the rest go on', async () => {
    releases.push(createRelease({ id: 'ep2', episodes: [2] }));
    contents.ep2 = [season1[1]];
    await manager.start(target, 1, pick('good'));
    await reach('waiting');
    await manager.start(target, 1, pick('ep2'), { replace: true });
    await vi.waitFor(() => expect(manager.list().map((r) => r.step)).toEqual(['waiting', 'waiting']));
    expect(manager.list().map((r) => r.episodes)).toEqual(expect.arrayContaining([[1, 3], [2]]));
    expect([...torrents.get('good')!.wanted].sort()).toEqual([0, 2]);
    expect(deleteFiles).not.toHaveBeenCalled();
  });

  it('goes on with what is there on retry', async () => {
    await manager.start(target, 1, pick('good'));
    await reach('waiting');
    torrents.get('good')!.state = 'error';
    await look();
    expect(record().step).toBe('failed');
    await manager.retry(record().id);
    await reach('waiting');
    expect(deleteTorrentsImpl).not.toHaveBeenCalled();
    expect(inspect).toHaveBeenCalledTimes(1);
    expect(torrents.get('good')!.state).toBe('downloading');
  });

  it('only hides what is finished', async () => {
    await manager.start(target, 1, pick('good'));
    await reach('waiting');
    expect(() => manager.dismiss(record().id)).toThrow('Only finished downloads');
    await finish('good');
    await reach('ready');
    manager.dismiss(record().id);
    expect(manager.list()).toEqual([]);
    expect(removerCancel).not.toHaveBeenCalled();
  });

  it('passes pre-import movie snapshot to waitForLibrary when replacing a movie', async () => {
    const movieTarget = { tmdbId: 555, format: 'movie', title: 'Film' };
    info = createInfo({
      source: 'radarr',
      title: 'Film',
      year: 2024,
      names: [{ title: 'Film', season: null }],
      episodes: [],
    });
    releases = [createRelease({ id: 'film', title: 'Film 2024 1080p', seasons: [], episodes: null })];
    contents = { film: ['R/Film.2024.1080p.mkv'] };
    parse.mockResolvedValueOnce({ parsedMovieInfo: { movieTitles: ['Film'], year: 2024 } });
    getMovieSnapshot.mockResolvedValueOnce({
      jellyfinId: 'jf-old-movie',
      dateCreated: '2024-01-01T00:00:00.000Z',
      path: '/movies/Film/old.mkv',
      size: 1000,
    });
    getReplacedItemIds.mockResolvedValueOnce(['jf-old-movie']);

    await manager.start(movieTarget, null, pick('film'), { replacing: true });
    await vi.waitFor(() => expect(manager.list()[0].step).toBe('waiting'));
    await finish('film');
    await vi.waitFor(() => expect(manager.list()[0].step).toBe('ready'));
    expect(waitForLibrary).toHaveBeenCalledWith(
      {
        tmdbId: 555,
        mediaType: 'movie',
        season: null,
        episodes: [],
        excludeJellyfinId: 'jf-old-movie',
        previousMediaPath: '/movies/Film/old.mkv',
        previousMediaSize: 1000,
      },
      expect.any(AbortSignal)
    );
    expect(onItemsReplaced).toHaveBeenCalledWith(['jf-old-movie']);
  });

  it('downloads exactly the release that was picked, whatever its quality', async () => {
    releases.push(createRelease({ id: 'second', resolution: 720, subtitles: 'other' }));
    await manager.start(target, 1, pick('second'));
    await reach('waiting');
    expect([...torrents.keys()]).toEqual(['second']);
  });

  it('says why a picked release was refused', async () => {
    releases = [createRelease({ id: 'wrong' })];
    contents.wrong = season2;
    await manager.start(target, 1, pick('wrong'));
    await reach('failed');
    expect(record().reason).toBe('This release contains Season 2, not Season 1');
    expect(torrents.size).toBe(0);
  });

  it('does not blame the releases when qBittorrent is off', async () => {
    inspect.mockRejectedValue(new UnreachableError('qBittorrent does not answer'));
    await manager.start(target, 1, pick('good'));
    await reach('failed');
    expect(record().reason).toBe('qBittorrent does not answer');
  });

  it('keeps a failed import and tries only that part again', async () => {
    importFiles.mockRejectedValueOnce(new Error('Sonarr does not answer'));
    await manager.start(target, 1, pick('good'));
    await reach('waiting');
    await finish('good');
    await reach('failed');
    expect(torrents.has('good')).toBe(true);

    await manager.retry(record().id);
    await look();
    await reach('ready');
    expect(inspect).toHaveBeenCalledTimes(1);
  });

  it('downloads the same release again on retry', async () => {
    releases.push(createRelease({ id: 'second', seeders: 500 }));
    await manager.start(target, 1, pick('good'));
    await reach('waiting');
    torrents.clear();
    await look();
    await reach('failed');
    await manager.retry(record().id);
    await reach('waiting');
    expect([...torrents.keys()]).toEqual(['good']);
  });

  it('downloads again when a finished torrent was removed before it was added to the library', async () => {
    importFiles.mockRejectedValueOnce(new Error('Sonarr does not answer'));
    await manager.start(target, 1, pick('good'));
    await reach('waiting');
    await finish('good');
    await reach('failed');
    await manager.retry(record().id);
    torrents.clear();
    await look();
    expect(record().step).toBe('failed');
    await manager.retry(record().id);
    await reach('waiting');
    expect([...torrents.keys()]).toEqual(['good']);
  });

  it('adds a movie to Radarr on retry when that failed the first time', async () => {
    const movie = { tmdbId: 555, format: 'movie', title: 'Film' };
    info = createInfo({ source: 'radarr', title: 'Film', year: 2024, names: [{ title: 'Film', season: null }], episodes: [], arrId: undefined });
    releases = [createRelease({ id: 'film', title: 'Film 2024 1080p', seasons: [], episodes: null })];
    contents = { film: ['R/Film.2024.1080p.mkv'] };
    parse.mockResolvedValue({ parsedMovieInfo: { movieTitles: ['Film'], year: 2024 } });
    addMovie.mockRejectedValueOnce(new Error('Radarr does not answer'));
    await manager.start(movie, null, pick('film'));
    await vi.waitFor(() => expect(manager.list()[0].step).toBe('failed'));
    expect(manager.list()[0].reason).toContain('Radarr');
    expect(startImpl).not.toHaveBeenCalled();
    await manager.retry(manager.list()[0].id);
    await vi.waitFor(() => expect(manager.list()[0].step).toBe('waiting'));
    expect(addMovie).toHaveBeenCalledTimes(2);
    expect(manager.list()[0].arrId).toBe(99);
    parse.mockResolvedValue({});
  });

  it('refuses to retry a download that another one is replacing right now', async () => {
    await manager.start(target, 1, pick('good'));
    await reach('waiting');
    torrents.get('good')!.state = 'error';
    await look();
    const old = record().id;
    let release = () => {};
    deleteTorrentsImpl.mockReturnValueOnce(new Promise<void>((resolve) => (release = resolve)));
    releases = [createRelease({ id: 'second' })];
    await manager.start(target, 1, pick('second'), { replace: true });
    await vi.waitFor(() => expect(deleteTorrentsImpl).toHaveBeenCalled());
    await expect(manager.retry(old)).rejects.toThrow('replacing it right now');
    release();
    await reach('waiting');
    expect(manager.list()).toHaveLength(1);
    expect([...torrents.keys()]).toEqual(['second']);
  });

  it('does not start the same season twice', async () => {
    await manager.start(target, 1, pick('good'));
    await expect(manager.start(target, 1, pick('good'))).rejects.toThrow(AlreadyRunningError);
    await manager.start(target, 2, pick('good')).catch(() => {});
    expect(manager.list()).toHaveLength(2);
  });

  it('downloads other episodes of the same season side by side', async () => {
    releases = [1, 2].map((n) => createRelease({ id: `ep${n}`, episodes: [n] }));
    contents = { ep1: [season1[0]], ep2: [season1[1]] };
    await manager.start(target, 1, pick('ep1'));
    await manager.start(target, 1, pick('ep2'));
    await vi.waitFor(() => expect(manager.list().map((r) => r.step)).toEqual(['waiting', 'waiting']));
    expect([...torrents.keys()].sort()).toEqual(['ep1', 'ep2']);
    expect(manager.list().map((r) => r.episodes).sort()).toEqual([[1], [2]]);
  });

  describe('chosen episodes', () => {
    const [first, second, third] = [1, 2, 3].map((n) => ({ releaseId: `ep${n}`, episodes: [n] }));

    beforeEach(() => {
      releases = [
        createRelease({ id: 'good' }),
        ...[1, 2, 3].map((n) => createRelease({ id: `ep${n}`, episodes: [n] })),
      ];
      contents = { good: season1, ep1: [season1[0]], ep2: [season1[1]], ep3: [season1[2]] };
    });

    it('takes only those out of a pack', async () => {
      await manager.start(target, 1, pick('good', [1, 3]));
      await reach('waiting');
      expect([...torrents.get('good')!.wanted]).toEqual([0, 2]);
      expect(manager.isRunning(target, 1, [2])).toBe(false);
    });

    it('leaves the rest open when a release does not have all of them', async () => {
      contents.good = season1.slice(0, 2);
      await manager.start(target, 1, pick('good', [1, 2, 3]));
      await reach('waiting');
      expect(record().missing).toEqual([3]);
      expect(manager.isRunning(target, 1, [3])).toBe(false);
    });

    it('comes from several releases as one download, and one bad release stops nothing', async () => {
      contents.ep2 = season2;
      await manager.start(target, 1, [first, second, third]);
      await reach('waiting');
      expect(manager.list()).toHaveLength(1);
      expect([...torrents.keys()]).toEqual(['ep1', 'ep3']);
      expect(record()).toMatchObject({ episodes: [1, 3], missing: [2] });
    });

    it('adds what is finished to the library while a slow release goes on', async () => {
      await manager.start(target, 1, [first, second]);
      await reach('waiting');
      await finish('ep1');
      await reach('downloading');
      expect(importFiles.mock.calls.map((call) => call[3][0].episodes)).toEqual([[1]]);

      await manager.cancel(record().id);
      // What was installed already goes too
      expect(removerCancel.mock.calls[0][1]).toMatchObject({
        episodeIds: [1001, 1002],
        libraryFileIds: [1, 2, 3],
      });
      expect(torrents.size).toBe(0);
    });

    it('goes on with all of them after a restart and after a failure', async () => {
      await manager.start(target, 1, [first, second]);
      await reach('waiting');
      await finish('ep1');
      await reach('downloading');
      torrents.delete('ep2');
      await look();
      expect(record().step).toBe('failed');

      inspect.mockClear();
      await manager.retry(record().id);
      await reach('waiting');
      expect(inspect).toHaveBeenCalledTimes(1);

      const saved = record();
      saved.step = 'checking';
      saved.parts = [];
      (manager as unknown as { deps: ManagerDeps }).deps.store.save();
      manager = createManager();
      manager.resume();
      await reach('waiting');
      expect(record().parts.map((p) => p.hash)).toEqual(['ep1', 'ep2']);
    });

    it('shows what is inside a release and leaves nothing behind', async () => {
      contents.good = [...season1, 'R/Something Else.mkv', 'R/NCOP.mkv'];
      const signal = new AbortController().signal;
      const found = await manager.readContents(target, 1, 'good', signal);
      expect(found.files.map((f) => f.episodes)).toEqual([[1], [2], [3]]);
      expect(found.unknown.map((f) => f.name)).toEqual(['Something Else.mkv']);
      expect(torrents.size).toBe(0);

      inspect.mockClear();
      expect(await manager.readContents(target, 1, 'good', signal)).toBe(found);
      expect(inspect).not.toHaveBeenCalled();
    });
  });

  it('does not download an episode twice', async () => {
    releases = [
      createRelease({ id: 'ep1', episodes: [1] }),
      createRelease({ id: 'first', episodes: [1, 2] }),
    ];
    await manager.start(target, 1, pick('ep1'));
    await expect(manager.start(target, 1, pick('first'))).rejects.toThrow(AlreadyRunningError);
    await expect(manager.start(target, 1, pick('good'))).rejects.toThrow('no longer listed');
  });

  it('cancels one season and leaves the other in the same torrent', async () => {
    releases = [createRelease({ id: 'big', seasons: [1, 2] })];
    await manager.start(target, 1, pick('big'));
    await manager.start(target, 2, pick('big'));
    await reach('waiting');
    await reach('waiting', 2);
    expect([...torrents.get('big')!.wanted].sort()).toEqual([0, 1, 2, 3, 4]);

    await manager.cancel(record().id);
    expect([...torrents.get('big')!.wanted].sort()).toEqual([3, 4]);
    expect(removerCancel).toHaveBeenCalledWith(target, expect.objectContaining({ season: 1, episodeIds: null }));
    expect(record(2).step).toBe('waiting');
  });

  it('downloads every season of one release and gives each its own download', async () => {
    releases = [createRelease({ id: 'big', seasons: [1, 2] })];
    info.episodes.filter((e) => e.seasonNumber === 2).forEach((e) => (e.hasFile = true));
    await manager.start(target, 'all', pick('big'));
    expect(manager.list()).toHaveLength(1);
    await expect(manager.start(target, 2, pick('big'))).rejects.toThrow(AlreadyRunningError);

    await reach('waiting');
    await reach('waiting', 2);
    expect(inspect).toHaveBeenCalledTimes(1);
    expect([...torrents.get('big')!.wanted].sort()).toEqual([0, 1, 2, 3, 4]);
    expect(manager.list().map((r) => [r.season, r.replacing, r.alsoSeasons])).toEqual(
      expect.arrayContaining([
        [1, false, undefined],
        [2, true, undefined],
      ])
    );

    await finish('big');
    await reach('ready');
    await reach('ready', 2);
    expect(importFiles).toHaveBeenCalledTimes(2);
    expect(torrents.size).toBe(0);
  });

  it('downloads nothing when a season is missing from the files', async () => {
    releases = [createRelease({ id: 'big', seasons: [1, 2] })];
    contents = { big: season1 };
    await manager.start(target, 'all', pick('big'));
    await reach('failed');
    expect(record().reason).toBe('This release contains Season 1, not Season 2');
    expect(manager.list()).toHaveLength(1);
    expect(startImpl).not.toHaveBeenCalled();
    expect(torrents.size).toBe(0);

    contents = { big: [...season1, ...season2] };
    await manager.retry(record().id);
    await reach('waiting');
    await reach('waiting', 2);
  });

  it('stops every season with a cancel before the files are checked', async () => {
    releases = [createRelease({ id: 'big', seasons: [1, 2] })];
    await manager.start(target, 'all', pick('big'));
    await manager.cancel(record().id);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(manager.list()).toEqual([]);
    expect(torrents.size).toBe(0);
  });

  it('removes what was just added when a cancel comes during the import', async () => {
    let finishImport = (_ids: number[]) => {};
    importFiles.mockReturnValue(new Promise<number[]>((resolve) => (finishImport = resolve)));
    await manager.start(target, 1, pick('good'));
    await reach('waiting');
    await finish('good');
    const cancelled = manager.cancel(record().id);
    finishImport([91, 92]);
    await cancelled;
    expect(removerCancel).toHaveBeenCalledWith(target, {
      arrId: 7,
      season: 1,
      episodeIds: null,
      libraryFileIds: [91, 92],
    });
    expect(manager.list()).toEqual([]);
  });

  it('starts nothing after a cancel during the search', async () => {
    await manager.start(target, 1, pick('good'));
    await manager.cancel(record().id);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(manager.list()).toEqual([]);
    expect(torrents.size).toBe(0);
    expect(removerCancel).not.toHaveBeenCalled();
  });

  it('keeps a running download while qBittorrent is not set up', async () => {
    await manager.start(target, 1, pick('good'));
    await reach('waiting');
    isQbitRemoved = true;
    await look();
    expect(record().step).toBe('waiting');
    isQbitRemoved = false;
    await look();
    expect(record().step).not.toBe('failed');
  });

  it('notices a torrent that was removed in qBittorrent', async () => {
    await manager.start(target, 1, pick('good'));
    await reach('waiting');
    torrents.clear();
    await look();
    expect(record()).toMatchObject({ step: 'failed', reason: 'The torrent was removed in qBittorrent' });
  });

  it('continues after a restart', async () => {
    await manager.start(target, 1, pick('good'));
    await reach('waiting');
    manager = createManager();
    expect(record().step).toBe('waiting');
    await finish('good');
    await reach('ready');
  });

  it('resumes a checking record with parts by ensuring movie, start, and followUpcoming', async () => {
    const store = new DownloadStore(dir);
    torrents.set('good', { progress: 0, dlspeed: 0, state: 'stoppedDL', wanted: new Set([0]) });
    store.records.set('r-chk', {
      id: 'r-chk',
      target: { tmdbId: 100, format: 'movie', title: 'Movie' },
      season: null,
      step: 'checking',
      startedAt: Date.now(),
      changedAt: Date.now(),
      picks: [{ releaseId: 'good', episodes: null }],
      episodes: null,
      parts: [
        {
          hash: 'good',
          release: createRelease({ id: 'good' }),
          files: [{ index: 0, path: 'R/M.mkv', sizeBytes: 300 * MB, episodes: [1], episodeIds: [1] }],
          imported: false,
          libraryFileIds: [],
        },
      ],
    });
    store.save();

    manager = createManager();
    manager.resume();
    await vi.waitFor(() => expect(manager.list()[0].step).toBe('waiting'));
    expect(addMovie).toHaveBeenCalledWith(expect.objectContaining({ tmdbId: 100 }));
    expect(torrents.get('good')?.state).toBe('downloading');
  });

  it('fails a checking record with 0 parts and cleans up only its own orphan torrents', async () => {
    const store = new DownloadStore(dir);
    const orphan = { progress: 0, dlspeed: 0, state: 'metaDL', wanted: new Set<number>() };
    torrents.set('orphan', { ...orphan, tags: `${store.ownerTag}-1a2b3c4d` });
    torrents.set('other-server', { ...orphan, tags: 'yotsuba-ffffffff-1a2b3c4d' });
    store.records.set('r-empty', {
      id: 'r-empty',
      target,
      season: 1,
      step: 'checking',
      startedAt: Date.now(),
      changedAt: Date.now(),
      picks: [{ releaseId: 'orphan', episodes: null }],
      episodes: null,
      parts: [],
    });
    store.save();

    manager = createManager();
    manager.resume();
    await vi.waitFor(() => expect(manager.list()[0].step).toBe('failed'));
    await vi.waitFor(() => expect(torrents.has('orphan')).toBe(false));
    expect(torrents.has('other-server')).toBe(true);
  });

  it('preserves record parts when qBit delete fails and preserves record when remover.cancel fails', async () => {
    await manager.start(target, 1, pick('good'));
    await reach('waiting');

    deleteTorrentsImpl.mockRejectedValueOnce(new Error('qbit error'));
    await expect(manager.cancel(record().id)).rejects.toThrow('qbit error');
    expect(record().parts).toHaveLength(1);

    removerCancel.mockRejectedValueOnce(new Error('sonarr error'));
    await expect(manager.cancel(record().id)).rejects.toThrow('sonarr error');
    expect(record()).toMatchObject({
      step: 'failed',
      reason: 'This was not cancelled completely. sonarr error',
    });
    await manager.cancel(record().id);
    expect(manager.list()).toEqual([]);
  });

  it('isolates a single getFiles failure without marking qBittorrent offline', async () => {
    await manager.start(target, 1, pick('good'));
    await reach('waiting');
    getFilesImpl.mockRejectedValueOnce(new Error('bad torrent'));
    await look();
    expect(manager.isTorrentClientAnswering).toBe(true);
  });

  it('aborts prior subtitle search when searchSubtitles is called again', async () => {
    let firstAborted = false;
    followSubtitles.mockImplementationOnce(
      (_src: string, _id: number, _eps: number[], signal: AbortSignal) =>
        new Promise<boolean>((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            firstAborted = true;
            reject(signal.reason);
          });
        })
    );
    followSubtitles.mockResolvedValueOnce(true);

    await manager.start(target, 1, pick('good'));
    await reach('waiting');
    await finish('good');
    await reach('ready');
    await vi.waitFor(() => expect(followSubtitles).toHaveBeenCalledTimes(1));

    manager.searchSubtitles(record().id);
    expect(firstAborted).toBe(true);
    await vi.waitFor(() => expect(record().subtitles).toBe('found'));
  });

  it('keeps temporarySeries entry when removeUnused fails and protects failed records', async () => {
    const store = new DownloadStore(dir);
    store.temporarySeries.set(77, Date.now() - 20 * 60_000);
    store.save();
    removeUnused.mockRejectedValueOnce(new Error('Sonarr offline'));
    manager = createManager();
    await look();
    expect(store.temporarySeries.has(77)).toBe(true);
    const reloaded = new DownloadStore(dir);
    expect(reloaded.temporarySeries.has(77)).toBe(true);

    // Protect series while a failed record references it (awaiting retry)
    reloaded.records.set('r-fail', {
      id: 'r-fail',
      target,
      season: 1,
      arrId: 77,
      step: 'failed',
      startedAt: Date.now(),
      changedAt: Date.now(),
      picks: [{ releaseId: 'good', episodes: null }],
      episodes: null,
      parts: [],
    });
    reloaded.save();
    removeUnused.mockClear();
    manager = createManager();
    await look();
    expect(removeUnused).not.toHaveBeenCalled();
  });

  it('does not double-count uppercase or shared hashes in freeGB', async () => {
    const store = new DownloadStore(dir);
    const GB = 1024 ** 3;
    store.records.set('r1', {
      id: 'r1',
      target,
      season: 1,
      step: 'waiting',
      startedAt: Date.now(),
      changedAt: Date.now(),
      picks: [{ releaseId: 'h1', episodes: null }],
      episodes: null,
      parts: [
        {
          hash: 'ABCD',
          release: createRelease({ id: 'h1' }),
          files: [{ index: 0, path: 'R/1.mkv', sizeBytes: 100 * GB, episodes: [1], episodeIds: [1] }],
          imported: false,
          libraryFileIds: [],
        },
      ],
    });
    store.records.set('r2', {
      id: 'r2',
      target,
      season: 2,
      step: 'waiting',
      startedAt: Date.now(),
      changedAt: Date.now(),
      picks: [{ releaseId: 'h2', episodes: null }],
      episodes: null,
      parts: [
        {
          hash: 'UNSEEN',
          release: createRelease({ id: 'h2' }),
          files: [{ index: 0, path: 'R/2.mkv', sizeBytes: 10 * GB, episodes: [1], episodeIds: [2] }],
          imported: false,
          libraryFileIds: [],
        },
      ],
    });
    store.records.set('r3', {
      id: 'r3',
      target,
      season: 2,
      step: 'waiting',
      startedAt: Date.now(),
      changedAt: Date.now(),
      picks: [{ releaseId: 'h2', episodes: null }],
      episodes: null,
      parts: [
        {
          hash: 'unseen',
          release: createRelease({ id: 'h2' }),
          files: [{ index: 0, path: 'R/2.mkv', sizeBytes: 10 * GB, episodes: [1], episodeIds: [2] }],
          imported: false,
          libraryFileIds: [],
        },
      ],
    });
    store.save();

    torrents.set('abcd', { progress: 0.5, dlspeed: 0, state: 'downloading', wanted: new Set([0]) });
    manager = createManager();
    await look();
    // 500 GB disk - 0 running (amount_left is 0 in stub) - 10 GB unseen (deduped across r2/r3) = 490 GB
    expect(manager.freeGB()).toBe(490);
  });

  it('retries a failed download using persisted release metadata when search cache is gone', async () => {
    const hash = '0123456789abcdef0123456789abcdef01234567';
    contents[hash] = season1;
    releases = [];
    const store = new DownloadStore(dir);
    store.records.set('r-retry', {
      id: 'r-retry',
      target,
      season: 1,
      step: 'failed',
      startedAt: Date.now(),
      changedAt: Date.now(),
      picks: [{ releaseId: hash, episodes: null, release: {
        id: hash,
        title: '[Group] Bakemonogatari S01 (BD 1080p)',
        indexer: 'Nyaa',
        sizeGB: 1,
        seasons: [1],
        episodes: null,
        confirmed: true,
        infoHash: hash,
      } }],
      episodes: null,
      parts: [],
    });
    store.save();

    manager = createManager();
    await manager.retry('r-retry');
    await vi.waitFor(() => expect(manager.list()[0].step).toBe('waiting'), { timeout: 2000, interval: 5 });
    expect(torrents.has(hash)).toBe(true);
  });

  it('clears subtitle searching state without pinning ready record as missing on Bazarr outage', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    followSubtitles.mockRejectedValueOnce(new Error('Bazarr does not answer'));
    await manager.start(target, 1, pick('good'));
    await reach('waiting');
    await finish('good');
    await reach('ready');
    await vi.waitFor(() => expect(record().subtitles).toBeUndefined());
    expect(record().step).toBe('ready');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('wires active download checker and excludes only the cancelling record', async () => {
    const checker = setActiveDownloadChecker.mock.calls[0]?.[0] as
      | ((t: typeof target) => boolean)
      | undefined;
    expect(checker).toBeTypeOf('function');

    await manager.start(target, 1, pick('good'));
    await reach('waiting');
    expect(checker!(target)).toBe(true);
    expect(manager.hasOtherDownloads(target, record(1).id)).toBe(false);

    releases = [createRelease({ id: 'second', seasons: [2] })];
    contents.second = season2;
    await manager.start(target, 2, pick('second'));
    await reach('waiting', 2);

    let sawOtherDuringCancel = false;
    removerCancel.mockImplementationOnce(async () => {
      sawOtherDuringCancel = checker!(target);
    });
    await manager.cancel(record(1).id);
    expect(sawOtherDuringCancel).toBe(true);

    let sawSelfDuringLastCancel = true;
    removerCancel.mockImplementationOnce(async () => {
      sawSelfDuringLastCancel = checker!(target);
    });
    await manager.cancel(record(2).id);
    expect(sawSelfDuringLastCancel).toBe(false);
  });

  it('retries a 100% complete failed download after restart without wiping the torrent', async () => {
    const store = new DownloadStore(dir);
    store.records.set('r-done', {
      id: 'r-done',
      target,
      season: 1,
      arrId: 7,
      step: 'failed',
      startedAt: Date.now(),
      changedAt: Date.now(),
      picks: [{ releaseId: 'good', episodes: null }],
      episodes: null,
      parts: [
        {
          hash: 'good',
          release: createRelease({ id: 'good' }),
          files: [{ index: 0, path: season1[0], sizeBytes: 300 * MB, episodes: [1], episodeIds: [1001] }],
          imported: false,
          libraryFileIds: [],
        },
      ],
    });
    store.save();
    torrents.set('good', { progress: 1, dlspeed: 0, state: 'stalledUP', wanted: new Set([0]) });

    manager = createManager();
    await look();
    expect(manager.getLivePart('good')).toBeUndefined();

    await manager.retry('r-done');
    expect(deleteTorrentsImpl).not.toHaveBeenCalled();
    expect(inspect).not.toHaveBeenCalled();
    expect(manager.list()[0].step).toBe('downloading');
    await look();
    await vi.waitFor(() => expect(manager.list()[0].step).toBe('ready'));
  });

  it('takes only some episodes out of a download, also while it is still opened', async () => {
    await manager.start(target, 1, pick('good'));
    expect(record().step).toBe('checking');
    await manager.forget(target, 1, [1]);
    expect(record().parts.flatMap((p) => p.files.flatMap((f) => f.episodes))).not.toContain(1);
    expect(torrents.get('good')!.wanted.has(0)).toBe(false);
    expect(torrents.get('good')!.wanted.has(1)).toBe(true);

    await manager.forget(target, 1, Array.from({ length: 50 }, (_, i) => i + 1));
    expect(manager.list()).toEqual([]);
    expect(torrents.size).toBe(0);
  });

  it('waits for an active import task before forget drops torrents', async () => {
    let finishImport = (_ids: number[]) => {};
    importFiles.mockReturnValueOnce(new Promise<number[]>((resolve) => (finishImport = resolve)));

    await manager.start(target, 1, pick('good'));
    await reach('waiting');
    await finish('good');
    await vi.waitFor(() => expect(record().step).toBe('importing'));

    let forgetDone = false;
    const forgetting = manager.forget(target, 1).then(() => {
      forgetDone = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(forgetDone).toBe(false);
    expect(deleteTorrentsImpl).not.toHaveBeenCalled();

    finishImport([1, 2, 3]);
    await forgetting;
    expect(manager.list()).toEqual([]);
  });

  it('releases the torrent and skips start and followUpcoming when cancelled after setWanted', async () => {
    let releaseSetWanted = () => {};
    const enteredSetWanted = new Promise<void>((resolve) => {
      setWantedImpl.mockImplementation(async (_hash: string, _indexes: number[], wanted: boolean) => {
        if (wanted) {
          resolve();
          await new Promise<void>((done) => {
            releaseSetWanted = done;
          });
        }
      });
    });

    await manager.start(target, 1, pick('good'));
    await enteredSetWanted;
    const cancelling = manager.cancel(record().id);
    releaseSetWanted();
    await cancelling;
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(manager.list()).toEqual([]);
    expect(torrents.size).toBe(0);
    expect(startImpl).not.toHaveBeenCalled();
    expect(followUpcoming).not.toHaveBeenCalled();
  });

  /** Holds the check of a release until the returned function is called. */
  const holdInspection = () => {
    let go = () => {};
    const entered = new Promise<void>((resolve) => {
      inspect.mockImplementationOnce(async () => {
        resolve();
        await new Promise<void>((done) => (go = done));
      });
    });
    return { entered, go: () => go() };
  };

  it('releases the torrent when cancelled while its files are being read', async () => {
    const held = holdInspection();
    await manager.start(target, 1, pick('good'));
    await held.entered;
    const cancelling = manager.cancel(record().id);
    held.go();
    await cancelling;
    await vi.waitFor(() => expect(torrents.size).toBe(0));
    expect(manager.list()).toEqual([]);
    expect(startImpl).not.toHaveBeenCalled();
  });

  /** A download that failed, ready to be tried again. */
  const failOnce = async () => {
    inspect.mockRejectedValueOnce(new Error('No answer'));
    await manager.start(target, 1, pick('good'));
    await reach('failed');
  };

  it('leaves nothing running after two retries at once and a cancel', async () => {
    await failOnce();
    const held = holdInspection();
    const { id } = record();
    await Promise.all([manager.retry(id), manager.retry(id)]);
    await held.entered;
    const cancelling = manager.cancel(id);
    held.go();
    await cancelling;
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(manager.list()).toEqual([]);
    expect(torrents.size).toBe(0);
    expect(startImpl).not.toHaveBeenCalled();
  });

  it('starts the torrent once after two retries at once', async () => {
    await failOnce();
    const { id } = record();
    await Promise.all([manager.retry(id), manager.retry(id)]);
    await reach('waiting');
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(record().parts).toHaveLength(1);
    expect(startImpl).toHaveBeenCalledTimes(1);
  });

  it('keeps what another retry found while it waited for qBittorrent', async () => {
    await failOnce();
    const { qbit } = (manager as unknown as { deps: ManagerDeps }).deps;
    let answerLate = () => {};
    vi.spyOn(qbit, 'getTorrents')
      .mockResolvedValueOnce([])
      .mockReturnValueOnce(new Promise((resolve) => (answerLate = () => resolve([]))));
    const { id } = record();
    const retries = [manager.retry(id), manager.retry(id)];
    await reach('waiting');
    inspect.mockClear();
    answerLate();
    await Promise.all(retries);
    await reach('waiting');
    expect(inspect).not.toHaveBeenCalled();
    expect(record().parts).toHaveLength(1);
  });

  it('does not start again when it is cancelled during a retry', async () => {
    await failOnce();
    const { id } = record();
    const retrying = manager.retry(id);
    const cancelling = manager.cancel(id);
    await expect(retrying).rejects.toThrow('no longer exists');
    await cancelling;
    expect(manager.list()).toEqual([]);
    expect(torrents.size).toBe(0);
  });

  it('leaves a download to the cancel that is already running', async () => {
    await manager.start(target, 1, pick('good'));
    await reach('waiting');
    let finishCancel = () => {};
    removerCancel.mockReturnValueOnce(new Promise<void>((resolve) => (finishCancel = resolve)));
    const { id } = record();
    const cancelling = manager.cancel(id);
    await vi.waitFor(() => expect(removerCancel).toHaveBeenCalled());
    await manager.forget(target, 1);
    expect(manager.isCancelling(id)).toBe(true);
    expect(manager.list()).toHaveLength(1);
    finishCancel();
    await cancelling;
    expect(manager.list()).toEqual([]);
  });

  it('stops looking at qBittorrent once the server stops', async () => {
    vi.useFakeTimers();
    try {
      manager.resume();
      expect(vi.getTimerCount()).toBe(1);
      manager.stop();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('aborts in-flight task signals when stop() is called', async () => {
    let taskSignal: AbortSignal | undefined;
    let entered = () => {};
    const started = new Promise<void>((resolve) => (entered = resolve));
    inspect.mockImplementationOnce(
      (_result: unknown, opts: { signal?: AbortSignal }) =>
        new Promise<void>((_resolve, reject) => {
          taskSignal = opts.signal;
          entered();
          opts.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        })
    );

    await manager.start(target, 1, pick('good'));
    await started;
    expect(taskSignal?.aborted).toBe(false);

    manager.stop();
    expect(taskSignal?.aborted).toBe(true);
  });

  it('does not call followUpcoming when cancelled after addPart starts the torrent', async () => {
    let releaseStart = () => {};
    const enteredStart = new Promise<void>((resolve) => {
      startImpl.mockImplementationOnce(async () => {
        resolve();
        await new Promise<void>((done) => {
          releaseStart = done;
        });
      });
    });

    await manager.start(target, 1, pick('good'));
    await enteredStart;
    const cancelling = manager.cancel(record().id);
    releaseStart();
    await cancelling;
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(manager.list()).toEqual([]);
    expect(followUpcoming).not.toHaveBeenCalled();
  });

  it('stops waiting only for the episodes of the entry when it is cancelled', async () => {
    followUpcoming.mockResolvedValue({ entries: [4], episodeIds: [977] });
    await manager.start(target, 1, pick('good'));
    await reach('waiting');
    const { arrId } = record();
    await manager.cancel(record().id);
    expect(stopFollowing).toHaveBeenCalledWith(arrId, [4]);
    expect(removerCancel.mock.calls[0][1].episodeIds).toEqual(expect.arrayContaining([977]));
  });

  describe('overview', () => {
    const read = () =>
      new DownloadOverviewReader(manager, {
        request: arrRequest,
        sources: ['sonarr', 'radarr'],
      } as unknown as ArrTitles).read();

    it('shows the real numbers of a running download', async () => {
      await manager.start(target, 1, pick('good'));
      await reach('waiting');
      Object.assign(torrents.get('good')!, { progress: 0.5, dlspeed: 2 * MB });
      await look();
      const { downloads, speedMBs, unreachable } = await read();
      expect(unreachable).toEqual([]);
      expect(speedMBs).toBe(2);
      expect(downloads[0]).toMatchObject({
        startedBy: 'app',
        step: 'downloading',
        progressPct: 50,
        speedMBs: 2,
        etaSeconds: 60,
        // Everyone who shares it, not only the ones it is connected to
        seeders: 90,
        episodes: [1, 2, 3].map((number) => ({ number, progressPct: 50 })),
      });
    });

    it('leaves out numbers that nobody knows', async () => {
      await manager.start(target, 1, pick('good'));
      await reach('waiting');
      const [view] = (await read()).downloads;
      for (const key of ['progressPct', 'speedMBs', 'etaSeconds', 'seeders'] as const) {
        expect(view[key]).toBeUndefined();
      }
    });

    it('names the services that do not answer', async () => {
      isQbitDown = true;
      await look();
      arrRequest.mockImplementation(async (source: string, url: string) => {
        if (source === 'radarr') throw new UnreachableError('Radarr does not answer');
        return url.startsWith('queue') ? { records: [] } : [];
      });
      const { unreachable, speedMBs } = await read();
      expect(unreachable).toEqual(['Radarr', 'qBittorrent']);
      expect(speedMBs).toBeNull();
    });

    it('lists what Sonarr started by itself, with the reason when it is blocked', async () => {
      arrRequest.mockImplementation(async (source: string, url: string) => {
        if (source === 'radarr' || !url.startsWith('queue')) return url.startsWith('queue') ? {} : [];
        const series = { tmdbId: 5, title: 'Frieren', path: '/data/anime/Frieren' };
        const entry = { downloadId: 'ABC', seasonNumber: 2, series, title: 'Frieren S02 1080p WEB-DL' };
        return {
          records: [1, 2].map((n) => ({
            ...entry,
            id: n,
            episode: { episodeNumber: n },
            trackedDownloadState: 'importBlocked',
            statusMessages: [{ messages: ['No files found'] }],
          })),
        };
      });
      expect((await read()).downloads).toMatchObject([
        {
          startedBy: 'sonarr',
          format: 'anime-series',
          season: 2,
          step: 'failed',
          reason: 'No files found',
          episodes: [{ number: 1 }, { number: 2 }],
        },
      ]);
    });

    it('isolates 404 on EpisodeSearch commands, skips tmdbId 0 placeholders, and defaults missing qBit state to waiting', async () => {
      arrRequest.mockImplementation(async (source: string, url: string) => {
        if (source === 'radarr') return url.startsWith('queue') ? { records: [] } : [];
        if (url.startsWith('queue')) {
          return {
            records: [
              {
                id: 1,
                downloadId: 'MISSING-IN-QBIT',
                seasonNumber: 1,
                size: 1000,
                sizeleft: 1000,
                series: { tmdbId: 5, title: 'Frieren' },
              },
              {
                id: 2,
                downloadId: 'NO-TMDB',
                seasonNumber: 1,
                series: { tmdbId: 0, title: 'Placeholder' },
              },
            ],
          };
        }
        if (url === 'command') {
          return [
            {
              id: 77,
              name: 'EpisodeSearch',
              status: 'started',
              body: { episodeIds: [999] },
            },
          ];
        }
        if (url === 'episode/999') {
          throw new RefusedError('Sonarr did not accept this: Episode not found', 404);
        }
        return [];
      });

      const { downloads, unreachable } = await read();
      expect(unreachable).toEqual([]);
      expect(downloads).toHaveLength(1);
      expect(downloads[0]).toMatchObject({
        tmdbId: 5,
        step: 'waiting',
      });
    });

    it('avoids NaN progressPct when totalBytes is 0', async () => {
      const store = new DownloadStore(dir);
      store.records.set('r-zero', {
        id: 'r-zero',
        target,
        season: 1,
        step: 'downloading',
        startedAt: Date.now(),
        changedAt: Date.now(),
        picks: [{ releaseId: 'zero', episodes: null }],
        episodes: null,
        parts: [
          {
            hash: 'zero',
            release: createRelease({ id: 'zero' }),
            files: [],
            imported: false,
            libraryFileIds: [],
          },
        ],
      });
      store.save();
      torrents.set('zero', { progress: 0.5, dlspeed: 0, state: 'downloading', wanted: new Set() });
      manager = createManager();
      await look();
      const [view] = (await read()).downloads;
      expect(view.progressPct).toBeUndefined();
    });
  });

  it('preserves another season external subtitle files in shared multi-season torrents', async () => {
    const store = new DownloadStore(dir);
    store.records.set('s1', {
      id: 's1',
      target,
      season: 1,
      arrId: 1,
      step: 'downloading',
      startedAt: Date.now(),
      changedAt: Date.now(),
      picks: [{ releaseId: 'pack', episodes: null }],
      episodes: [1],
      parts: [
        {
          hash: 'pack',
          release: createRelease({ id: 'pack', seasons: [1, 2] }),
          files: [{ index: 0, path: 'S01E01.mkv', sizeBytes: 300 * MB, episodeIds: [1], episodes: [1] }],
          subtitleIndexes: [1],
          imported: false,
          libraryFileIds: [],
        },
      ],
    });
    store.records.set('s2', {
      id: 's2',
      target,
      season: 2,
      arrId: 1,
      step: 'downloading',
      startedAt: Date.now(),
      changedAt: Date.now(),
      picks: [{ releaseId: 'pack', episodes: null }],
      episodes: [1],
      parts: [
        {
          hash: 'pack',
          release: createRelease({ id: 'pack', seasons: [1, 2] }),
          files: [{ index: 2, path: 'S02E01.mkv', sizeBytes: 300 * MB, episodeIds: [2], episodes: [1] }],
          subtitleIndexes: [3],
          imported: false,
          libraryFileIds: [],
        },
      ],
    });
    store.save();

    contents.pack = ['S01E01.mkv', 'S01E01.en.srt', 'S02E01.mkv', 'S02E01.en.srt'];
    torrents.set('pack', { progress: 0.5, dlspeed: 0, state: 'downloading', wanted: new Set([0, 1, 2, 3]) });
    manager = createManager();
    await manager.cancel('s1');

    // Only season 1 video (0) and subtitle (1) should be deselected; season 2 video (2) and subtitle (3) stay wanted
    expect(torrents.get('pack')?.wanted).toEqual(new Set([2, 3]));
    expect(deleteTorrentsImpl).not.toHaveBeenCalled();
  });
});
