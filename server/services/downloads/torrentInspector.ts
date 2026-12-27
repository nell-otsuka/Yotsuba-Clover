import { createHash, randomUUID } from 'node:crypto';
import { sleep } from '../../utils/sleep.js';
import type { QbitClient, QbitFileDto, TorrentSource } from '../qbitClient.js';
import type { IndexerResult, ProwlarrClient } from './prowlarrClient.js';

export const TORRENT_CATEGORY = 'yotsuba';
const ADD_TIMEOUT_MS = 20_000;
const FILES_TIMEOUT_MS = 90_000;
const POLL_MS = 500;
const HASH = /^[0-9a-f]{40}$/;
const MAGNET_BTIH = /[?&]xt=urn:btih:([0-9a-f]{40}|[a-z2-7]{32})(?:&|$)/i;
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export interface InspectedTorrent {
  hash: string;
  files: QbitFileDto[];
}

export function ownTags(torrent: { tags: string }, ownerTag: string): string[] {
  return torrent.tags
    .split(',')
    .map((t) => t.trim())
    .filter((t) => t.startsWith(`${ownerTag}-`));
}

/** Another Yotsuba Clover may use the same qBittorrent, so the category alone is not enough. */
export function isOwnTorrent(torrent: { category: string; tags: string }, ownerTag: string): boolean {
  return torrent.category === TORRENT_CATEGORY && ownTags(torrent, ownerTag).length > 0;
}

/** Marks finished torrents that stay in qBittorrent until their files are deleted. */
export const seedingTag = (ownerTag: string) => `seeding-${ownerTag}`;

export function isSeeding(torrent: { tags: string }, ownerTag: string): boolean {
  return hasTag(torrent.tags, seedingTag(ownerTag));
}

function hasTag(tags: string, target: string): boolean {
  return tags.split(',').some((t) => t.trim() === target);
}

function decodeBase32(input: string): Buffer | null {
  const upper = input.toUpperCase();
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (let i = 0; i < upper.length; i++) {
    const idx = BASE32.indexOf(upper[i]);
    if (idx === -1) return null;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((value >>> bits) & 0xff);
    }
  }
  return Buffer.from(bytes);
}

export function extractInfoHashFromMagnet(magnet: string): string | null {
  const match = MAGNET_BTIH.exec(magnet);
  if (!match) return null;
  const raw = match[1];
  if (raw.length === 40) return raw.toLowerCase();
  const decoded = decodeBase32(raw);
  return decoded && decoded.length === 20 ? decoded.toString('hex') : null;
}

function readBencodeByteLength(data: Uint8Array, start: number): { length: number; next: number } | null {
  let pos = start;
  let length = 0;
  if (pos >= data.length || data[pos] < 0x30 || data[pos] > 0x39) return null;
  while (pos < data.length && data[pos] >= 0x30 && data[pos] <= 0x39) {
    length = length * 10 + (data[pos] - 0x30);
    pos++;
  }
  if (pos >= data.length || data[pos] !== 0x3a) return null;
  const next = pos + 1;
  if (next + length > data.length) return null;
  return { length, next };
}

function skipBencodeList(data: Uint8Array, start: number): number | null {
  let pos = start + 1;
  while (pos < data.length && data[pos] !== 0x65) {
    const next = skipBencodeValue(data, pos);
    if (next === null) return null;
    pos = next;
  }
  return pos < data.length ? pos + 1 : null;
}

function skipBencodeDict(data: Uint8Array, start: number): number | null {
  let pos = start + 1;
  while (pos < data.length && data[pos] !== 0x65) {
    const key = readBencodeByteLength(data, pos);
    if (!key) return null;
    const next = skipBencodeValue(data, key.next + key.length);
    if (next === null) return null;
    pos = next;
  }
  return pos < data.length ? pos + 1 : null;
}

function skipBencodeValue(data: Uint8Array, start: number): number | null {
  if (start >= data.length) return null;
  const byte = data[start];
  if (byte === 0x69) {
    const end = data.indexOf(0x65, start + 1);
    return end === -1 ? null : end + 1;
  }
  if (byte === 0x6c) return skipBencodeList(data, start);
  if (byte === 0x64) return skipBencodeDict(data, start);
  const str = readBencodeByteLength(data, start);
  return str ? str.next + str.length : null;
}

export function extractInfoHashFromTorrent(data: Uint8Array): string | null {
  if (data.length < 2 || data[0] !== 0x64) return null;
  let pos = 1;
  while (pos < data.length && data[pos] !== 0x65) {
    const key = readBencodeByteLength(data, pos);
    if (!key) return null;
    const keyBytes = data.subarray(key.next, key.next + key.length);
    const valueStart = key.next + key.length;
    const valueEnd = skipBencodeValue(data, valueStart);
    if (valueEnd === null) return null;
    if (
      key.length === 4 &&
      keyBytes[0] === 0x69 &&
      keyBytes[1] === 0x6e &&
      keyBytes[2] === 0x66 &&
      keyBytes[3] === 0x6f
    ) {
      return createHash('sha1').update(data.subarray(valueStart, valueEnd)).digest('hex');
    }
    pos = valueEnd;
  }
  return null;
}

async function extractInfoHashFromSource(source: TorrentSource): Promise<string | null> {
  if ('magnet' in source) return extractInfoHashFromMagnet(source.magnet);
  try {
    const bytes = new Uint8Array(await source.file.arrayBuffer());
    return extractInfoHashFromTorrent(bytes);
  } catch {
    return null;
  }
}

function assertMatchingHash(expected: string | undefined, actual: string | null, indexer: string): void {
  if (expected && HASH.test(expected) && actual && actual !== expected) {
    throw new Error(`${indexer} gave a different torrent than the one that was chosen`);
  }
}

/** Adds a torrent and reads its list of files, without downloading any video yet. */
export class TorrentInspector {
  constructor(
    private readonly prowlarr: ProwlarrClient,
    private readonly qbit: QbitClient,
    private readonly ownerTag: string
  ) {}

  async inspect(
    result: IndexerResult,
    opts: { savePath: string; isShared: (hash: string) => boolean; signal: AbortSignal }
  ): Promise<InspectedTorrent> {
    const prepared = await this.prepareSource(result, opts);
    if ('files' in prepared) return prepared;
    return this.addAndWaitForFiles(prepared.source, prepared.expected, result.indexer, opts);
  }

  private async prepareSource(
    result: IndexerResult,
    opts: { isShared: (hash: string) => boolean; signal: AbortSignal }
  ): Promise<InspectedTorrent | { source: TorrentSource; expected?: string }> {
    let expected = result.infoHash?.toLowerCase();
    if (expected) {
      const reused = await this.handleExisting(expected, opts);
      if (reused) return reused;
    }
    const source = await this.prowlarr.fetchTorrent(result);
    opts.signal.throwIfAborted();

    const parsedHash = await extractInfoHashFromSource(source);
    assertMatchingHash(expected, parsedHash, result.indexer);
    if (!expected && parsedHash) {
      expected = parsedHash;
      const reused = await this.handleExisting(expected, opts);
      if (reused) return reused;
    }
    return { source, expected };
  }

  private async addAndWaitForFiles(
    source: TorrentSource,
    expected: string | undefined,
    indexer: string,
    opts: { savePath: string; signal: AbortSignal }
  ): Promise<InspectedTorrent> {
    const tag = `${this.ownerTag}-${randomUUID().slice(0, 8)}`;
    await this.qbit.addForInspection(source, { tag, category: TORRENT_CATEGORY, savePath: opts.savePath });

    let hash = '';
    try {
      hash = await this.waitForTorrent(tag, opts.signal);
      assertMatchingHash(expected, hash, indexer);
      if ('magnet' in source) await this.qbit.setForced(hash, true);
      return { hash, files: await this.waitForFiles(hash, opts.signal) };
    } catch (err) {
      await (hash ? this.qbit.deleteTorrents([hash], true) : this.cleanupByTag(tag)).catch(() => {});
      throw err;
    }
  }

  private async handleExisting(
    expected: string,
    opts: { isShared: (hash: string) => boolean; signal: AbortSignal }
  ): Promise<InspectedTorrent | null> {
    const existing = (await this.qbit.getTorrents()).find((t) => t.hash.toLowerCase() === expected);
    if (!existing) return null;
    // Files that are missing are added to it, and those that are there are copied again
    if (opts.isShared(expected) || isSeeding(existing, this.ownerTag)) {
      return { hash: expected, files: await this.waitForFiles(expected, opts.signal) };
    }
    // What is left of an earlier download of the same release. The library has its own files.
    // Never touch torrents of the user or of another Yotsuba Clover.
    if (isOwnTorrent(existing, this.ownerTag)) {
      await this.qbit.deleteTorrents([expected], true);
      return null;
    }
    throw new Error('This torrent already exists in qBittorrent outside Yotsuba');
  }

  private async cleanupByTag(tag: string): Promise<void> {
    const torrents = await this.qbit.getTorrents();
    const tagged = torrents
      .filter((t) => t.category === TORRENT_CATEGORY && hasTag(t.tags, tag))
      .map((t) => t.hash.toLowerCase());
    if (tagged.length > 0) await this.qbit.deleteTorrents(tagged, true);
  }

  private async waitForTorrent(tag: string, signal: AbortSignal): Promise<string> {
    const deadline = Date.now() + ADD_TIMEOUT_MS;
    while (Date.now() < deadline) {
      const torrents = await this.qbit.getTorrents();
      const own = torrents.find((t) => hasTag(t.tags, tag));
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
