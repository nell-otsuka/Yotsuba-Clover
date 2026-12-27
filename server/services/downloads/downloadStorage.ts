import type { DownloadPart, DownloadRecord } from '../../store/downloadStore.js';
import type { DiskSpace } from '../../utils/diskSpace.js';
import type { QbitTorrentDto } from '../qbitClient.js';
import type { DownloadTarget } from './arrTitles.js';
import {
  episodeIdsOf,
  GB,
  isSameTitle,
  listFileEpisodes,
  partIndexes,
  sharesEpisodes,
  uniqueNumbers,
} from './downloadTypes.js';
import type { DownloadManagerDeps, LivePart, SeasonMatch, TaskEntry } from './downloadTypes.js';
import type { SeasonChoice } from './releaseReader.js';
import type { WantedFile } from './torrentFiles.js';
import { isSeeding, ownTags, seedingTag, TORRENT_CATEGORY } from './torrentInspector.js';

export interface StorageContext {
  deps: DownloadManagerDeps;
  live: Map<string, LivePart>;
  tasks: Map<string, TaskEntry>;
  cancellingIds: Set<string>;
  getTorrents: () => QbitTorrentDto[];
  list: () => DownloadRecord[];
  drop: (record: DownloadRecord) => void;
}

export function isSameSeason(
  record: DownloadRecord,
  target: DownloadTarget,
  season: SeasonChoice,
  episodes: number[] | null
): boolean {
  const isCovered =
    season === 'all' ||
    record.season === season ||
    (season !== null && Boolean(record.alsoSeasons?.includes(season)));
  return isSameTitle(record.target, target) && isCovered && sharesEpisodes(record.episodes, episodes);
}

/** Space that is left once everything that is downloading has finished. */
export function calculateFreeGB(
  disk: DiskSpace | null,
  torrents: QbitTorrentDto[],
  records: DownloadRecord[]
): number | null {
  if (!disk) return null;
  const own = new Set(records.flatMap((r) => r.parts.map((p) => p.hash.toLowerCase())));
  const seen = new Set<string>();
  let running = 0;
  for (const torrent of torrents) {
    const hash = torrent.hash.toLowerCase();
    if (seen.has(hash)) continue;
    seen.add(hash);
    // Torrents that are only opened to read their files count once they are chosen
    if (torrent.category !== TORRENT_CATEGORY || own.has(hash)) {
      const left = Number.isFinite(torrent.amount_left) ? Math.max(0, torrent.amount_left) : 0;
      running += left;
    }
  }
  const startingFiles = new Map<string, number>();
  for (const record of records) {
    for (const part of record.parts) {
      const hash = part.hash.toLowerCase();
      if (part.imported || seen.has(hash)) continue;
      for (const file of part.files) {
        const key = `${hash}:${file.index}`;
        if (!startingFiles.has(key)) startingFiles.set(key, file.sizeBytes);
      }
    }
  }
  const starting = [...startingFiles.values()].reduce((sum, size) => sum + size, 0);
  return Math.max(0, (disk.freeBytes - running - starting) / GB);
}

export function filesOfOtherRecords(
  records: DownloadRecord[],
  hash: string,
  record?: DownloadRecord
): Set<number> {
  const parts = records
    .filter((r) => r.id !== record?.id)
    .flatMap((r) => r.parts)
    .filter((p) => p.hash === hash && !p.imported);
  return new Set(parts.flatMap((p) => partIndexes(p)));
}

/** Removes a torrent, or only its own files while another season still needs the same one. */
export async function releaseTorrentPart(
  ctx: StorageContext,
  hash: string,
  indexes: number[],
  record?: DownloadRecord
): Promise<void> {
  const others = filesOfOtherRecords(ctx.list(), hash, record);
  if (others.size > 0) {
    await ctx.deps.qbit.setWanted(hash, indexes.filter((i) => !others.has(i)), false);
    return;
  }
  ctx.live.delete(hash);
  const torrent = ctx.getTorrents().find((t) => t.hash.toLowerCase() === hash);
  if (torrent && isSeeding(torrent, ctx.deps.store.ownerTag)) {
    const files = await ctx.deps.qbit.getFiles(hash);
    const unfinished = files.filter((f) => indexes.includes(f.index) && f.progress < 1);
    await ctx.deps.qbit.setWanted(hash, unfinished.map((f) => f.index), false);
    await ctx.deps.qbit.start(hash);
    return;
  }
  await ctx.deps.qbit.deleteTorrents([hash], true);
  if (torrent) {
    await ctx.deps.qbit.deleteTags(ownTags(torrent, ctx.deps.store.ownerTag)).catch(() => {});
  }
}

/** What happens to a torrent once its files are in the library. */
export async function finishImportedTorrent(
  ctx: StorageContext,
  part: DownloadPart,
  torrent: QbitTorrentDto,
  record: DownloadRecord
): Promise<void> {
  if (!ctx.deps.keepsSeeding()) {
    await releaseTorrentPart(ctx, part.hash, partIndexes(part), record);
    return;
  }
  const { qbit, store } = ctx.deps;
  if (filesOfOtherRecords(ctx.list(), part.hash, record).size === 0) {
    ctx.live.delete(part.hash);
    await qbit.addTag(part.hash, seedingTag(store.ownerTag));
    await qbit.deleteTags(ownTags(torrent, store.ownerTag));
    await qbit.setForced(part.hash, false);
  }
  await qbit.start(part.hash);
}

export async function dropRecordTorrents(ctx: StorageContext, record: DownloadRecord): Promise<void> {
  ctx.tasks.get(record.id)?.controller.abort();
  ctx.tasks.delete(record.id);
  const toRemove = record.parts.filter((p) => !p.imported);
  const failed = new Set<DownloadPart>();
  let firstErr: unknown;
  for (const part of toRemove) {
    try {
      await releaseTorrentPart(ctx, part.hash, partIndexes(part), record);
    } catch (err) {
      failed.add(part);
      firstErr ??= err;
    }
  }
  if (firstErr !== undefined) {
    record.parts = record.parts.filter((p) => p.imported || failed.has(p));
    ctx.deps.store.save();
    throw firstErr;
  }
  record.parts = [];
  ctx.deps.store.save();
}

/** Torrents that keep sharing files which were just deleted from the library. */
export async function dropSeedingCopiesForSizes(ctx: StorageContext, sizes: number[]): Promise<void> {
  const { qbit, store } = ctx.deps;
  const deleted = new Set(sizes.filter((size) => size > 0));
  if (deleted.size === 0) return;
  const records = ctx.list();
  const copies: string[] = [];
  for (const torrent of await qbit.getTorrents()) {
    const hash = torrent.hash.toLowerCase();
    if (!isSeeding(torrent, store.ownerTag) || filesOfOtherRecords(records, hash).size > 0) continue;
    const files = await qbit.getFiles(hash);
    if (files.some((f) => deleted.has(f.size))) copies.push(hash);
  }
  await qbit.deleteTorrents(copies, true);
}

/** Other downloads that hold some of the same episodes. */
function findOverlappingRecords(
  ctx: StorageContext,
  record: DownloadRecord,
  episodes: number[] | null
): DownloadRecord[] {
  return ctx.list().filter(
    (r) =>
      r.id !== record.id &&
      !ctx.cancellingIds.has(r.id) &&
      isSameSeason(r, record.target, record.season, episodes)
  );
}

async function waitForOverlappingTasks(
  ctx: StorageContext,
  record: DownloadRecord,
  episodes: number[] | null,
  signal: AbortSignal
): Promise<void> {
  for (const other of findOverlappingRecords(ctx, record, episodes)) {
    const isEarlier = other.startedAt < record.startedAt;
    if (other.step === 'importing' || (other.step === 'checking' && isEarlier)) {
      await ctx.tasks.get(other.id)?.done;
      signal.throwIfAborted();
    }
  }
}

async function clearOverlappingAndOthers(
  ctx: StorageContext,
  record: DownloadRecord,
  episodes: number[] | null,
  signal: AbortSignal
): Promise<boolean> {
  let isInstalled = Boolean(record.replacing);
  for (const other of findOverlappingRecords(ctx, record, episodes)) {
    if (other.step === 'checking') continue;
    isInstalled = (await takeOutOverlappingEpisodes(ctx, other, episodes)) || isInstalled;
    signal.throwIfAborted();
  }
  for (const other of record.endsOthers ?? []) {
    await ctx.deps.remover.clear(record.target, other);
    isInstalled = true;
    signal.throwIfAborted();
  }
  return isInstalled;
}

async function deleteReplacedLibraryFiles(
  ctx: StorageContext,
  record: DownloadRecord,
  open: DownloadPart[],
  episodes: number[] | null,
  signal: AbortSignal
): Promise<void> {
  const { target, season, arrId } = record;
  const itemIds =
    (await ctx.deps
      .getReplacedItemIds?.({
        tmdbId: target.tmdbId,
        mediaType: season === null ? 'movie' : 'tv',
        season,
        episodes: episodes ?? [],
      })
      .catch(() => [])) ?? [];
  await ctx.deps.remover.deleteFiles(target, {
    arrId,
    episodeIds: season === null ? null : episodeIdsOf(open),
    except: record.parts.flatMap((p) => p.libraryFileIds),
  });
  if (itemIds.length > 0) ctx.deps.onItemsReplaced?.(itemIds);
  signal.throwIfAborted();
}

/** Ends the downloads that this one replaces, and deletes the files it replaces. */
export async function makeRoomForRecord(
  ctx: StorageContext,
  record: DownloadRecord,
  signal: AbortSignal
): Promise<void> {
  const open = record.parts.filter((p) => !p.imported);
  if (open.length === 0) return;
  const episodes = record.season === null ? null : listFileEpisodes(open);
  await waitForOverlappingTasks(ctx, record, episodes, signal);
  const isInstalled = await clearOverlappingAndOthers(ctx, record, episodes, signal);
  if (!isInstalled) return;
  await deleteReplacedLibraryFiles(ctx, record, open, episodes, signal);
}

/** Takes episodes out of a download, or ends it when nothing is left. True when some were installed. */
async function takeOutOverlappingEpisodes(
  ctx: StorageContext,
  record: DownloadRecord,
  episodes: number[] | null
): Promise<boolean> {
  const isTaken = (file: WantedFile) =>
    episodes === null || file.episodes.every((n) => episodes.includes(n));
  const wasInstalled = record.parts.some((p) => p.imported && p.files.some(isTaken));
  if (record.parts.every((p) => p.files.every(isTaken))) {
    await dropRecordTorrents(ctx, record);
    ctx.drop(record);
    return wasInstalled;
  }
  for (const part of record.parts) {
    const taken = part.files.filter(isTaken);
    if (taken.length === 0) continue;
    const isAll = taken.length === part.files.length;
    if (!part.imported && isAll) {
      await releaseTorrentPart(ctx, part.hash, partIndexes(part), record);
    } else if (!part.imported) {
      const others = filesOfOtherRecords(ctx.list(), part.hash, record);
      const unwanted = taken.map((f) => f.index).filter((index) => !others.has(index));
      await ctx.deps.qbit.setWanted(part.hash, unwanted, false);
    }
    part.files = part.files.filter((f) => !isTaken(f));
  }
  record.parts = record.parts.filter((p) => p.files.length > 0);
  record.picks = record.picks.flatMap((pick) => {
    const left = record.parts.filter((p) => p.release.id === pick.releaseId);
    return left.length > 0 ? [{ ...pick, episodes: listFileEpisodes(left) }] : [];
  });
  record.episodes = listFileEpisodes(record.parts);
  ctx.deps.store.save();
  return wasInstalled;
}

/** What `makeRoom` will free for these files. */
export async function measureRoomForMatches(
  ctx: StorageContext,
  record: DownloadRecord,
  matches: SeasonMatch[]
): Promise<number> {
  const torrents = ctx.getTorrents();
  let bytes = 0;
  for (const other of record.endsOthers ?? []) {
    const isOther = ({ hash }: QbitTorrentDto) => other.torrentHashes.includes(hash.toLowerCase());
    bytes += torrents.filter(isOther).reduce((sum, t) => sum + t.size, 0);
  }
  for (const { season, files } of matches) {
    const episodes = season === null ? null : uniqueNumbers(files.flatMap((f) => f.episodes));
    const overlapping = findOverlappingRecords(ctx, { ...record, season }, episodes);
    for (const file of overlapping.flatMap((r) => r.parts.flatMap((p) => (p.imported ? [] : p.files)))) {
      if (!episodes || file.episodes.every((n) => episodes.includes(n))) bytes += file.sizeBytes;
    }
    if (record.replacing || overlapping.length > 0) {
      bytes += await ctx.deps.remover.measureFiles(record.target, {
        arrId: record.arrId,
        episodeIds: season === null ? null : files.flatMap((f) => f.episodeIds),
      });
    }
  }
  return bytes / GB;
}
