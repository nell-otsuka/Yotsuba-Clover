import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { ProwlarrClient, IndexerResult } from '../services/downloads/prowlarrClient.js';
import {
  extractInfoHashFromMagnet,
  extractInfoHashFromTorrent,
  TORRENT_CATEGORY,
  TorrentInspector,
} from '../services/downloads/torrentInspector.js';
import { QbitClient, QbitTorrentDto } from '../services/qbitClient.js';

function makeResult(overrides: Partial<IndexerResult> = {}): IndexerResult {
  return {
    title: 'Sample Release',
    indexer: 'Nyaa',
    size: 1024,
    seeders: 10,
    guid: 'g1',
    categories: [5000],
    ...overrides,
  };
}

function makeTorrent(overrides: Partial<QbitTorrentDto> = {}): QbitTorrentDto {
  return {
    hash: 'a'.repeat(40),
    name: 'Sample',
    progress: 0,
    dlspeed: 0,
    eta: 0,
    num_seeds: 5,
    num_complete: 5,
    size: 1000,
    amount_left: 1000,
    state: 'metaDL',
    category: TORRENT_CATEGORY,
    tags: '',
    save_path: '/downloads',
    ...overrides,
  };
}

function buildMinimalTorrent(name: string): { bytes: Uint8Array; infoHash: string } {
  const infoDict = `d6:lengthi1024e4:name${Buffer.byteLength(name)}:${name}12:piece lengthi16384e6:pieces20:${'x'.repeat(20)}e`;
  const full = `d8:announce10:http://a/a4:info${infoDict}e`;
  const infoHash = createHash('sha1').update(Buffer.from(infoDict, 'latin1')).digest('hex');
  return { bytes: Buffer.from(full, 'latin1'), infoHash };
}

describe('TorrentInspector', () => {
  it('extracts infoHash from hex and base32 magnet links', () => {
    const hex = '0123456789abcdef0123456789abcdef01234567';
    expect(extractInfoHashFromMagnet(`magnet:?xt=urn:btih:${hex.toUpperCase()}&dn=test`)).toBe(hex);
    // 32 'A' chars decode to 20 zero bytes
    expect(extractInfoHashFromMagnet(`magnet:?xt=urn:btih:${'A'.repeat(32)}`)).toBe('0'.repeat(40));
    expect(extractInfoHashFromMagnet('magnet:?dn=missinghash')).toBeNull();
  });

  it('extracts infoHash from bencoded .torrent files', () => {
    const { bytes, infoHash } = buildMinimalTorrent('movie.mkv');
    expect(extractInfoHashFromTorrent(bytes)).toBe(infoHash);
    expect(extractInfoHashFromTorrent(new TextEncoder().encode('not-a-torrent'))).toBeNull();
  });

  it('deletes an existing matching torrent only when it is its own', async () => {
    const hash = 'b'.repeat(40);
    const deleteTorrents = vi.fn(async () => undefined);
    const qbit = {
      getTorrents: vi.fn(async () => [makeTorrent({ hash, category: 'movies' })]),
      deleteTorrents,
      addForInspection: vi.fn(async () => undefined),
      getFiles: vi.fn(async () => []),
      setForced: vi.fn(async () => undefined),
    } as unknown as QbitClient;
    const prowlarr = { fetchTorrent: vi.fn() } as unknown as ProwlarrClient;
    const inspector = new TorrentInspector(prowlarr, qbit, 'yotsuba-mine');

    await expect(
      inspector.inspect(makeResult({ infoHash: hash }), {
        savePath: '/downloads',
        isShared: () => false,
        signal: new AbortController().signal,
      })
    ).rejects.toThrow(/outside Yotsuba/);
    expect(deleteTorrents).not.toHaveBeenCalled();
    expect(prowlarr.fetchTorrent).not.toHaveBeenCalled();
  });

  it('deletes an earlier torrent of its own before re-adding when not shared', async () => {
    const hash = 'c'.repeat(40);
    let addedTag = '';
    const deleteTorrents = vi.fn(async () => undefined);
    const getTorrents = vi
      .fn()
      .mockResolvedValueOnce([
        makeTorrent({ hash, category: TORRENT_CATEGORY, tags: 'yotsuba-mine-1a2b3c4d' }),
      ])
      .mockImplementation(async () => [makeTorrent({ hash, tags: addedTag })]);
    const qbit = {
      getTorrents,
      deleteTorrents,
      addForInspection: vi.fn(async (_source: unknown, opts: { tag: string }) => {
        addedTag = opts.tag;
      }),
      getFiles: vi.fn(async () => [{ index: 0, name: 'ep1.mkv', size: 100, progress: 0, priority: 1 }]),
      setForced: vi.fn(async () => undefined),
    } as unknown as QbitClient;
    const prowlarr = {
      fetchTorrent: vi.fn(async () => ({ magnet: `magnet:?xt=urn:btih:${hash}` })),
    } as unknown as ProwlarrClient;
    const inspector = new TorrentInspector(prowlarr, qbit, 'yotsuba-mine');

    const inspected = await inspector.inspect(makeResult({ infoHash: hash }), {
      savePath: '/downloads',
      isShared: () => false,
      signal: new AbortController().signal,
    });
    expect(deleteTorrents).toHaveBeenCalledWith([hash], true);
    expect(inspected.hash).toBe(hash);
  });

  it('rejects a .torrent whose parsed infoHash differs from expected', async () => {
    const { bytes } = buildMinimalTorrent('wrong.mkv');
    const qbit = {
      getTorrents: vi.fn(async () => []),
      deleteTorrents: vi.fn(async () => undefined),
      addForInspection: vi.fn(async () => undefined),
    } as unknown as QbitClient;
    const prowlarr = {
      fetchTorrent: vi.fn(async () => ({ file: new Blob([Buffer.from(bytes)]) })),
    } as unknown as ProwlarrClient;
    const inspector = new TorrentInspector(prowlarr, qbit, 'yotsuba-mine');

    await expect(
      inspector.inspect(makeResult({ infoHash: 'd'.repeat(40) }), {
        savePath: '/downloads',
        isShared: () => false,
        signal: new AbortController().signal,
      })
    ).rejects.toThrow(/different torrent/);
    expect(qbit.addForInspection).not.toHaveBeenCalled();
  });

  it('cleans up tagged torrent on abort even when waitForTorrent never returned hash', async () => {
    const hash = 'e'.repeat(40);
    let addedTag = '';
    const controller = new AbortController();
    const deleteTorrents = vi.fn(async () => undefined);
    const getTorrents = vi.fn().mockImplementation(async () => {
      if (!addedTag) return [];
      if (!controller.signal.aborted) {
        controller.abort();
        return [];
      }
      return [makeTorrent({ hash, category: TORRENT_CATEGORY, tags: addedTag })];
    });
    const qbit = {
      getTorrents,
      deleteTorrents,
      addForInspection: vi.fn(async (_src: unknown, opts: { tag: string }) => {
        addedTag = opts.tag;
      }),
      getFiles: vi.fn(async () => []),
      setForced: vi.fn(async () => undefined),
    } as unknown as QbitClient;
    const prowlarr = {
      fetchTorrent: vi.fn(async () => ({ magnet: `magnet:?xt=urn:btih:${hash}` })),
    } as unknown as ProwlarrClient;
    const inspector = new TorrentInspector(prowlarr, qbit, 'yotsuba-mine');

    await expect(
      inspector.inspect(makeResult(), {
        savePath: '/downloads',
        isShared: () => false,
        signal: controller.signal,
      })
    ).rejects.toThrow();
    expect(deleteTorrents).toHaveBeenCalledWith([hash], true);
  });
});
