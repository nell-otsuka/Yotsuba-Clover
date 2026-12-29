import type { DownloadPart, DownloadRecord } from '../../store/downloadStore.js';
import { isMovieFormat } from '../arrRequest.js';
import type { MovieMediaSnapshot } from '../jellyfinClient.js';
import type { QbitFileDto, QbitTorrentDto } from '../qbitClient.js';
import { finishImportedTorrent } from './downloadStorage.js';
import {
  BROKEN_STATES,
  isComplete,
  listFileEpisodes,
  READY_SHOWN_MS,
  RESULT_SHOWN_MS,
  RUNNING_STEPS,
  STALLED_STATES,
  TEMPORARY_SERIES_MS,
} from './downloadTypes.js';
import type { DownloadContext } from './downloadTypes.js';
import { isOwnTorrent } from './torrentInspector.js';

async function refreshOpenParts(
  ctx: DownloadContext,
  record: DownloadRecord,
  open: DownloadPart[]
): Promise<boolean> {
  for (const { hash } of open) {
    const torrent = ctx.torrents.find((t) => t.hash.toLowerCase() === hash);
    if (!torrent) {
      // Try Again must not take it for finished
      ctx.live.delete(hash);
      ctx.setStep(record, 'failed', 'The torrent was removed in qBittorrent');
      return false;
    }
    if (BROKEN_STATES.includes(torrent.state)) {
      ctx.setStep(record, 'failed', 'qBittorrent cannot write the files. The disk may be full.');
      return false;
    }
    const before = ctx.live.get(hash);
    const hasMoved =
      !before ||
      !STALLED_STATES.includes(torrent.state) ||
      torrent.progress !== before.torrent.progress;
    let files: QbitFileDto[];
    try {
      files = await ctx.deps.qbit.getFiles(hash);
    } catch {
      // Isolate a single torrent's getFiles failure so qBittorrent is not marked offline
      if (!before) return false;
      files = before.files;
    }
    ctx.live.set(hash, {
      torrent,
      files,
      movedAt: hasMoved ? Date.now() : before.movedAt,
    });
  }
  return true;
}

function dispatchCompletedParts(
  ctx: DownloadContext,
  record: DownloadRecord,
  open: DownloadPart[],
  torrents: QbitTorrentDto[]
): boolean {
  if (torrents.every(isComplete)) {
    ctx.setStep(record, 'importing');
    // Seasons from the same torrent share a folder, so they are moved one after another
    ctx.perform(record, (signal) =>
      ctx.importing.run(String(record.target.tmdbId), () => importWholeRecord(ctx, record, signal))
    );
    return true;
  }
  const done = open.filter((_, i) => isComplete(torrents[i]));
  if (done.length === 0) return false;
  // One slow release must not keep the finished ones out of the library
  ctx.setStep(record, 'importing');
  ctx.perform(record, (signal) =>
    ctx.importing.run(String(record.target.tmdbId), async () => {
      await importRecordParts(ctx, record, done, signal);
      await ctx.deps.refreshLibrary().catch(() => {});
      signal.throwIfAborted();
      ctx.setStep(record, 'downloading');
    })
  );
  return true;
}

export async function updateActiveRecord(
  ctx: DownloadContext,
  record: DownloadRecord
): Promise<void> {
  const open = record.parts.filter((p) => !p.imported);
  if (!(await refreshOpenParts(ctx, record, open))) return;
  // A cancel may have come in between
  if (ctx.deps.store.records.get(record.id) !== record || ctx.tasks.has(record.id)) return;
  if (ctx.cancellingIds.has(record.id)) return;

  const torrents = open.flatMap((p) => {
    const part = ctx.live.get(p.hash);
    return part ? [part.torrent] : [];
  });
  if (torrents.length !== open.length) return;
  if (dispatchCompletedParts(ctx, record, open, torrents)) return;

  const hasData = torrents.some((t) => t.dlspeed > 0 || t.progress > 0);
  ctx.setStep(record, hasData ? 'downloading' : 'waiting');
}

async function importWholeRecord(
  ctx: DownloadContext,
  record: DownloadRecord,
  signal: AbortSignal
): Promise<void> {
  const { deps } = ctx;
  const isMovie = isMovieFormat(record.target.format);
  const open = record.parts.filter((p) => !p.imported);
  const movieSnapshot = await importRecordParts(ctx, record, open, signal);
  await deps.refreshLibrary().catch(() => {});
  if (deps.waitForLibrary) {
    await deps
      .waitForLibrary(
        {
          tmdbId: record.target.tmdbId,
          mediaType: isMovie ? 'movie' : 'tv',
          season: record.season,
          episodes: listFileEpisodes(record.parts),
          ...(movieSnapshot
            ? {
                excludeJellyfinId: movieSnapshot.jellyfinId,
                previousMediaPath: movieSnapshot.path,
                previousMediaSize: movieSnapshot.size,
              }
            : {}),
        },
        signal
      )
      .catch(() => {});
  }
  signal.throwIfAborted();
  ctx.setStep(record, 'ready');
  if (record.needsSubtitles !== false) {
    followRecordSubtitles(ctx, record);
  }
}

/** Answers what a replaced movie was before. */
async function importRecordParts(
  ctx: DownloadContext,
  record: DownloadRecord,
  parts: DownloadPart[],
  signal: AbortSignal
): Promise<MovieMediaSnapshot | null> {
  signal.throwIfAborted();
  const { deps, live } = ctx;
  const isMovie = isMovieFormat(record.target.format);
  if (!record.arrId) throw new Error('This title is no longer in the library');
  let movieSnapshot: MovieMediaSnapshot | null = null;
  if (record.replacing && isMovie && parts.length > 0 && deps.getMovieSnapshot) {
    movieSnapshot = await deps.getMovieSnapshot(record.target.tmdbId).catch(() => null);
  }
  for (const part of parts) {
    signal.throwIfAborted();
    const livePart = live.get(part.hash);
    if (!livePart) throw new Error('The torrent state is no longer available. Try again.');
    await deps.qbit.stop(part.hash);
    part.libraryFileIds = await deps.importer.import(
      isMovie ? 'radarr' : 'sonarr',
      record.arrId,
      livePart.torrent,
      part.files,
      {
        keepFiles: deps.keepsSeeding(),
        signal,
        onPartlyAdded: (ids) => {
          part.libraryFileIds = ids;
          deps.store.save();
        },
      }
    );
    part.imported = true;
    deps.store.save();
    await finishImportedTorrent(ctx, part, livePart.torrent, record);
  }
  return movieSnapshot;
}

export function followRecordSubtitles(ctx: DownloadContext, record: DownloadRecord): void {
  const { deps } = ctx;
  const subtitles = deps.getSubtitles();
  if (!subtitles || record.step !== 'ready' || !record.arrId) return;
  const { arrId } = record;
  record.subtitles = 'searching';
  deps.store.save();
  ctx.perform(record, async (signal) => {
    try {
      const found = await subtitles.follow(
        isMovieFormat(record.target.format) ? 'radarr' : 'sonarr',
        arrId,
        record.parts.flatMap((p) => p.files.flatMap((f) => f.episodeIds)),
        signal
      );
      if (signal.aborted) return;
      record.subtitles = found ? 'found' : 'missing';
    } catch (err) {
      if (signal.aborted) return;
      console.warn('[downloads] subtitle follow failed:', err);
      record.subtitles = undefined;
    }
    record.changedAt = Date.now();
    deps.store.save();
  });
}

function tidyExpiredRecords(ctx: DownloadContext, now: number): void {
  for (const record of ctx.list()) {
    if (RUNNING_STEPS.includes(record.step) || ctx.tasks.has(record.id)) continue;
    const isSettled = record.step === 'ready' && record.subtitles !== 'missing';
    const shownFor = isSettled ? READY_SHOWN_MS : RESULT_SHOWN_MS;
    if (now - record.changedAt > shownFor) ctx.drop(record);
  }
}

async function tidyOrphanTorrents(ctx: DownloadContext): Promise<void> {
  const records = ctx.list();
  if (
    !ctx.isTorrentClientAnswering ||
    ctx.activeInspections > 0 ||
    records.some((r) => r.step === 'checking')
  ) {
    return;
  }
  const own = new Set(records.flatMap((r) => r.parts.map((p) => p.hash.toLowerCase())));
  const orphans = ctx.torrents
    .filter((t) => isOwnTorrent(t, ctx.deps.store.ownerTag) && !own.has(t.hash.toLowerCase()))
    .map((t) => t.hash.toLowerCase());
  if (orphans.length > 0) {
    await ctx.deps.qbit.deleteTorrents(orphans, true).catch(() => {});
  }
}

async function tidyTemporarySeries(ctx: DownloadContext, now: number): Promise<void> {
  const { store, titles } = ctx.deps;
  const records = ctx.list();
  for (const [seriesId, addedAt] of [...store.temporarySeries]) {
    const inUse = records.some(
      (r) =>
        (r.step === 'checking' && !r.arrId) ||
        (r.arrId === seriesId &&
          (RUNNING_STEPS.includes(r.step) || ctx.tasks.has(r.id) || r.step === 'failed'))
    );
    if (inUse || now - addedAt < TEMPORARY_SERIES_MS) continue;
    try {
      await titles.removeUnused(seriesId);
      store.temporarySeries.delete(seriesId);
      store.save();
    } catch {
      // Keep in temporarySeries so a later pass can retry removal
    }
  }
}

export async function tidyDownloads(ctx: DownloadContext): Promise<void> {
  const now = Date.now();
  tidyExpiredRecords(ctx, now);
  await tidyOrphanTorrents(ctx);
  await tidyTemporarySeries(ctx, now);
}
