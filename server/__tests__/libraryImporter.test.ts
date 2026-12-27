import { describe, expect, it, vi } from 'vitest';
import { ArrTitles } from '../services/downloads/arrTitles.js';
import { LibraryImporter } from '../services/downloads/libraryImporter.js';
import { WantedFile } from '../services/downloads/torrentFiles.js';
import { QbitClient, QbitTorrentDto } from '../services/qbitClient.js';

function makeTorrent(overrides: Partial<QbitTorrentDto> = {}): QbitTorrentDto {
  return {
    hash: 'abc',
    name: 'Release',
    progress: 1,
    dlspeed: 0,
    eta: 0,
    num_seeds: 5,
    num_complete: 5,
    size: 1000,
    amount_left: 0,
    state: 'stalledUP',
    category: 'yotsuba',
    tags: '',
    save_path: '/downloads/yotsuba',
    content_path: '/downloads/yotsuba/Release',
    ...overrides,
  };
}

const sampleFile: WantedFile = {
  index: 0,
  path: 'Release/Movie.mkv',
  sizeBytes: 1000,
  episodes: [1],
  episodeIds: [101],
};

describe('LibraryImporter', () => {
  it('resolves single-file content_path to parent folder and normalizes slashes and host case', async () => {
    const seenUrls: string[] = [];
    let importCalled = false;
    let bodySeen: Record<string, unknown> | undefined;
    const request = vi.fn(async (_source: string, path: string, opts?: { body?: unknown }) => {
      seenUrls.push(path);
      if (path === 'downloadclient') {
        return [{ enable: true, implementation: 'QBittorrent', fields: [{ name: 'host', value: 'QBIT' }] }];
      }
      if (path === 'remotepathmapping') {
        return [{ host: 'qbit', remotePath: '\\downloads\\', localPath: '/data/' }];
      }
      if (path.startsWith('manualimport')) {
        return [{ path: '/data/yotsuba/Movie.mkv', quality: {}, languages: [] }];
      }
      if (path.startsWith('moviefile')) {
        return importCalled ? [{ id: 77 }] : [];
      }
      if (path === 'command') {
        importCalled = true;
        bodySeen = opts?.body as Record<string, unknown>;
        return { id: 1 };
      }
      if (path === 'command/1') {
        return { status: 'completed' };
      }
      return [];
    });
    const importer = new LibraryImporter(
      { request, getEpisodes: vi.fn(async () => []) } as unknown as ArrTitles,
      {} as QbitClient
    );

    const ids = await importer.import(
      'radarr',
      10,
      makeTorrent({
        save_path: '\\\\downloads\\\\yotsuba',
        content_path: '\\downloads\\yotsuba\\Movie.mkv',
      }),
      [{ ...sampleFile, path: 'Movie.mkv' }]
    );

    expect(ids).toEqual([77]);
    expect(seenUrls.some((u) => u.includes(encodeURIComponent('/data/yotsuba')))).toBe(true);
    expect(bodySeen?.importMode).toBe('auto');
  });

  it('aborts command polling immediately when signal is aborted', async () => {
    const controller = new AbortController();
    let importStarted = false;
    const request = vi.fn(async (_source: string, path: string) => {
      if (path === 'downloadclient') return [];
      if (path === 'remotepathmapping') return [];
      if (path.startsWith('manualimport')) {
        return [{ path: '/downloads/yotsuba/Release/Movie.mkv', quality: {}, languages: [] }];
      }
      if (path.startsWith('moviefile')) return [];
      if (path === 'command') {
        importStarted = true;
        return { id: 9 };
      }
      if (path === 'command/9') {
        setTimeout(() => controller.abort(new DOMException('cancelled', 'AbortError')), 10);
        return { status: 'started' };
      }
      return [];
    });
    const importer = new LibraryImporter(
      { request, getEpisodes: vi.fn(async () => []) } as unknown as ArrTitles,
      {} as QbitClient
    );

    const started = Date.now();
    await expect(
      importer.import('radarr', 10, makeTorrent(), [sampleFile], { signal: controller.signal })
    ).rejects.toThrow();
    expect(importStarted).toBe(true);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('serializes followUpcoming updates and unmonitors aired episodes before monitoring season', async () => {
    const seriesState = {
      monitored: false,
      seasons: [
        { seasonNumber: 1, monitored: false },
        { seasonNumber: 2, monitored: false },
      ],
    };
    const putOrder: string[] = [];
    const request = vi.fn(
      async (_source: string, path: string, opts?: { method?: string; body?: unknown }) => {
        if (path === 'series/7' && (!opts?.method || opts.method === 'GET')) {
          return structuredClone(seriesState);
        }
        if (path === 'series/7' && opts?.method === 'PUT') {
          putOrder.push('series');
          const body = opts.body as typeof seriesState;
          seriesState.monitored = body.monitored;
          seriesState.seasons = body.seasons;
          return seriesState;
        }
        if (path === 'episode/monitor' && opts?.method === 'PUT') {
          const body = opts.body as { episodeIds: number[]; monitored: boolean };
          putOrder.push(`ep:${body.episodeIds.join(',')}:${body.monitored}`);
          return {};
        }
        return [];
      }
    );
    const getEpisodes = vi.fn(async () => [
      { id: 1, seasonNumber: 1, episodeNumber: 1, airDate: '2020-01-01', hasFile: false, episodeFileId: 0 },
      { id: 2, seasonNumber: 1, episodeNumber: 2, airDate: '2099-01-01', hasFile: false, episodeFileId: 0 },
      { id: 3, seasonNumber: 2, episodeNumber: 1, airDate: '2099-02-01', hasFile: false, episodeFileId: 0 },
    ]);
    const importer = new LibraryImporter(
      { request, getEpisodes } as unknown as ArrTitles,
      {} as QbitClient
    );

    const [a, b] = await Promise.all([
      importer.followUpcoming(7, 1),
      importer.followUpcoming(7, 2),
    ]);
    expect(a).toBe(true);
    expect(b).toBe(true);
    // Both seasons remain monitored (no lost update from concurrent PUTs)
    expect(seriesState.seasons).toEqual([
      { seasonNumber: 1, monitored: true },
      { seasonNumber: 2, monitored: true },
    ]);
    // Aired episode 1 was unmonitored before series PUT
    expect(putOrder.indexOf('ep:1:false')).toBeLessThan(putOrder.indexOf('series'));
  });

  it('fails when an episode still has its old file', async () => {
    const files: WantedFile[] = [
      { index: 0, path: 'Release/E01.mkv', sizeBytes: 500, episodes: [1], episodeIds: [101] },
      { index: 1, path: 'Release/E02.mkv', sizeBytes: 500, episodes: [2], episodeIds: [102] },
    ];
    let imported = false;
    const request = vi.fn(async (_source: string, path: string) => {
      if (path === 'downloadclient') return [];
      if (path === 'remotepathmapping') return [];
      if (path.startsWith('manualimport')) {
        return [
          { path: '/downloads/yotsuba/Release/E01.mkv', quality: {}, languages: [] },
          { path: '/downloads/yotsuba/Release/E02.mkv', quality: {}, languages: [] },
        ];
      }
      if (path === 'command') {
        imported = true;
        return { id: 4 };
      }
      if (path === 'command/4') return { status: 'completed' };
      return [];
    });
    const getEpisodes = vi.fn(async () =>
      imported
        ? [
            { id: 101, seasonNumber: 1, episodeNumber: 1, hasFile: true, episodeFileId: 10 },
            { id: 102, seasonNumber: 1, episodeNumber: 2, hasFile: true, episodeFileId: 20 },
          ]
        : [
            { id: 101, seasonNumber: 1, episodeNumber: 1, hasFile: true, episodeFileId: 10 },
            { id: 102, seasonNumber: 1, episodeNumber: 2, hasFile: false, episodeFileId: 0 },
          ]
    );
    const importer = new LibraryImporter(
      { request, getEpisodes } as unknown as ArrTitles,
      {} as QbitClient
    );

    await expect(
      importer.import('sonarr', 7, makeTorrent(), files)
    ).rejects.toThrow(/could not add the files/);
  });

  it('accepts new files for every episode', async () => {
    const files: WantedFile[] = [
      { index: 0, path: 'Release/E01.mkv', sizeBytes: 500, episodes: [1], episodeIds: [101] },
      { index: 1, path: 'Release/E02.mkv', sizeBytes: 500, episodes: [2], episodeIds: [102] },
    ];
    let imported = false;
    const request = vi.fn(async (_source: string, path: string) => {
      if (path === 'downloadclient') return [];
      if (path === 'remotepathmapping') return [];
      if (path.startsWith('manualimport')) {
        return [
          { path: '/downloads/yotsuba/Release/E01.mkv', quality: {}, languages: [] },
          { path: '/downloads/yotsuba/Release/E02.mkv', quality: {}, languages: [] },
        ];
      }
      if (path === 'command') {
        imported = true;
        return { id: 5 };
      }
      if (path === 'command/5') return { status: 'completed' };
      return [];
    });
    const getEpisodes = vi.fn(async () =>
      imported
        ? [
            { id: 101, seasonNumber: 1, episodeNumber: 1, hasFile: true, episodeFileId: 11 },
            { id: 102, seasonNumber: 1, episodeNumber: 2, hasFile: true, episodeFileId: 20 },
          ]
        : [
            { id: 101, seasonNumber: 1, episodeNumber: 1, hasFile: true, episodeFileId: 10 },
            { id: 102, seasonNumber: 1, episodeNumber: 2, hasFile: false, episodeFileId: 0 },
          ]
    );
    const importer = new LibraryImporter(
      { request, getEpisodes } as unknown as ArrTitles,
      {} as QbitClient
    );

    const ids = await importer.import('sonarr', 7, makeTorrent(), files);
    expect(ids).toEqual([11, 20]);
  });

  it('finishes an import that was interrupted, and tells what was added when it fails', async () => {
    const files: WantedFile[] = [1, 2].map((n) => ({
      index: n,
      path: `Release/E0${n}.mkv`,
      sizeBytes: 500,
      episodes: [n],
      episodeIds: [100 + n],
    }));
    const fileOf = new Map([[101, 11]]);
    let works = false;
    let polls = 0;
    const request = vi.fn(async (_source: string, path: string) => {
      if (path.startsWith('manualimport')) {
        return [{ path: '/downloads/yotsuba/Release/E02.mkv', quality: {}, languages: [] }];
      }
      if (path === 'command') return { id: 6 };
      if (path === 'command/6') {
        fileOf.set(102, works ? 23 : 22);
        if (!works) return { status: 'failed', message: 'Disk full' };
        if (polls++ === 0) throw new Error('Sonarr does not answer');
        return { status: 'completed' };
      }
      return [];
    });
    const getEpisodes = vi.fn(async () =>
      [101, 102].map((id) => ({ id, hasFile: fileOf.has(id), episodeFileId: fileOf.get(id) ?? 0 }))
    );
    const importer = new LibraryImporter(
      { request, getEpisodes } as unknown as ArrTitles,
      {} as QbitClient
    );
    const onPartlyAdded = vi.fn();
    await expect(
      importer.import('sonarr', 7, makeTorrent(), files, { onPartlyAdded })
    ).rejects.toThrow('Disk full');
    expect(onPartlyAdded).toHaveBeenCalledWith([11, 22]);

    works = true;
    expect(await importer.import('sonarr', 7, makeTorrent(), files)).toEqual([11, 23]);
  });
});
