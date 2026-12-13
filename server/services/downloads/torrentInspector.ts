import { randomUUID } from 'node:crypto';
import { sleep } from '../../utils/sleep.js';
import { QbitClient, QbitFileDto } from '../qbitClient.js';
import { IndexerResult, ProwlarrClient } from './prowlarrClient.js';

export const TORRENT_CATEGORY = 'yotsuba';
const ADD_TIMEOUT_MS = 20_000;
const FILES_TIMEOUT_MS = 90_000;
const POLL_MS = 500;
const HASH = /^[0-9a-f]{40}$/;

export interface InspectedTorrent {
  hash: string;
  files: QbitFileDto[];
}

/** Adds a torrent and reads its list of files, without downloading any video yet. */
export class TorrentInspector {
  constructor(
    private readonly prowlarr: ProwlarrClient,
    private readonly qbit: QbitClient
  ) {}

  async inspect(
    result: IndexerResult,
    opts: { savePath: string; isShared: (hash: string) => boolean; signal: AbortSignal }
  ): Promise<InspectedTorrent> {
    const expected = result.infoHash?.toLowerCase();
    if (expected) {
      const known = (await this.qbit.getTorrents()).some((t) => t.hash.toLowerCase() === expected);
      if (known && opts.isShared(expected)) {
        return { hash: expected, files: await this.waitForFiles(expected, opts.signal) };
      }
      // What is left of an earlier download of the same release. The library has its own files.
      if (known) await this.qbit.deleteTorrents([expected], true);
    }

    const source = await this.prowlarr.fetchTorrent(result);
    opts.signal.throwIfAborted();
    const tag = `${TORRENT_CATEGORY}-${randomUUID().slice(0, 8)}`;
    await this.qbit.addForInspection(source, { tag, category: TORRENT_CATEGORY, savePath: opts.savePath });

    let hash = '';
    try {
      hash = await this.waitForTorrent(tag, opts.signal);
      if (expected && HASH.test(expected) && hash !== expected) {
        throw new Error(`${result.indexer} gave a different torrent than the one that was chosen`);
      }
      if ('magnet' in source) await this.qbit.setForced(hash, true);
      return { hash, files: await this.waitForFiles(hash, opts.signal) };
    } catch (err) {
      if (hash) await this.qbit.deleteTorrents([hash], true).catch(() => {});
      throw err;
    }
  }

  private async waitForTorrent(tag: string, signal: AbortSignal): Promise<string> {
    const deadline = Date.now() + ADD_TIMEOUT_MS;
    while (Date.now() < deadline) {
      const torrents = await this.qbit.getTorrents();
      const own = torrents.find((t) => t.tags.split(',').some((own) => own.trim() === tag));
      if (own) return own.hash.toLowerCase();
      await sleep(POLL_MS, signal);
    }
    throw new Error('qBittorrent did not add the torrent');
  }

  private async waitForFiles(hash: string, signal: AbortSignal): Promise<QbitFileDto[]> {
    const deadline = Date.now() + FILES_TIMEOUT_MS;
    while (Date.now() < deadline) {
      const files = await this.qbit.getFiles(hash);
      if (files.length > 0) return files;
      await sleep(POLL_MS, signal);
    }
    throw new Error('Nobody is sharing this release right now');
  }
}
