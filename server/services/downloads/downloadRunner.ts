import { randomUUID } from 'node:crypto';
import type { DownloadPart, DownloadPick, DownloadRecord } from '../../store/downloadStore.js';
import type { DownloadTarget, TitleInfo } from './arrTitles.js';
import {
  compareRecordWithWanted,
  findPickedReleases,
  inspectPickedRelease,
} from './downloadInspection.js';
import {
  dropRecordTorrents,
  isSameSeason,
  makeRoomForRecord,
  releaseTorrentPart,
  takeOutOverlappingEpisodes,
} from './downloadStorage.js';
import {
  DownloadNotFoundError,
  episodeIdsOf,
  isSameTitle,
  NOT_LISTED,
  partIndexes,
  toSavedReleaseRef,
} from './downloadTypes.js';
import type { DownloadContext, Inspection, PickedRelease, StartOptions } from './downloadTypes.js';
import type { SeasonChoice } from './releaseReader.js';
import type { ReleaseSearch } from './releaseSearch.js';

interface TakeReleaseInput {
  record: DownloadRecord;
  pick: DownloadPick;
  found: PickedRelease;
  info: TitleInfo;
  signal: AbortSignal;
}

export function createDownloadRecord(
  search: ReleaseSearch,
  target: DownloadTarget,
  season: SeasonChoice,
  picks: DownloadPick[],
  options: StartOptions,
  episodes: number[] | null
): DownloadRecord {
  const [picked] = picks.map(({ releaseId }) => search.findRelease(releaseId, season));
  const [firstSeason, ...alsoSeasons] = season === 'all' ? (picked?.seasons ?? []) : [season];
  const now = Date.now();
  return {
    id: randomUUID(),
    target,
    season: firstSeason,
    ...(alsoSeasons.length > 0 ? { alsoSeasons: alsoSeasons.map(Number) } : {}),
    step: 'checking',
    startedAt: now,
    changedAt: now,
    picks: picks.map((pick) => {
      const release = search.findRelease(pick.releaseId, season);
      const result = search.findResult(pick.releaseId, season);
      return { ...pick, ...(release ? { release: toSavedReleaseRef(release, result) } : {}) };
    }),
    episodes,
    parts: [],
    ...(options.replacing ? { replacing: true } : {}),
    ...(options.endsOthers?.length ? { endsOthers: options.endsOthers } : {}),
    ...(options.kept ? { kept: options.kept } : {}),
  };
}

export async function downloadRecordPicks(
  ctx: DownloadContext,
  record: DownloadRecord,
  signal: AbortSignal
): Promise<void> {
  const { info, picked } = await findPickedReleases(ctx.deps.search, record, signal);
  signal.throwIfAborted();
  record.arrId = info.arrId;
  record.needsSubtitles = !info.inOwnLanguage;
  const refusals: string[] = [];
  for (const pick of record.picks) {
    if (record.parts.some((p) => p.release.id === pick.releaseId)) continue;
    const found = picked.get(pick.releaseId);
    const inspection = found
      ? await takePickedRelease(ctx, { record, pick, found, info, signal })
      : { refusal: NOT_LISTED };
    if ('refusal' in inspection) refusals.push(inspection.refusal);
    signal.throwIfAborted();
  }
  if (record.parts.every((p) => p.imported)) throw new Error(refusals[0] ?? NOT_LISTED);
  compareRecordWithWanted(record, info);
  await beginRecordDownload(ctx, record, signal);
}

/** Everything is checked. The old files go first, so that nothing is stored twice. */
async function beginRecordDownload(
  ctx: DownloadContext,
  record: DownloadRecord,
  signal: AbortSignal
): Promise<void> {
  if (record.season === null && !record.arrId) {
    record.arrId = await ctx.deps.titles.addMovie(record.target);
    ctx.deps.store.save();
    signal.throwIfAborted();
  }
  await makeRoomForRecord(ctx, record, signal);
  for (const part of record.parts) {
    if (part.imported) continue;
    await ctx.deps.qbit.start(part.hash);
    signal.throwIfAborted();
  }
  // Nobody waits for the next special
  if (record.season && record.arrId) {
    const follows = await ctx.deps.importer.followUpcoming(record.arrId, record.season, record.episodes);
    if (follows === true) record.followsSeason = true;
    else if (follows) record.follows = follows;
    signal.throwIfAborted();
  }
  ctx.setStep(record, 'waiting');
}

export async function resumeCheckingRecord(
  ctx: DownloadContext,
  record: DownloadRecord,
  signal: AbortSignal
): Promise<void> {
  signal.throwIfAborted();
  await beginRecordDownload(ctx, record, signal);
}

/** Seasons of one series can be in the same torrent, so they open it one after another. */
function takePickedRelease(
  ctx: DownloadContext,
  input: TakeReleaseInput
): Promise<Inspection> {
  const { record, info, signal } = input;
  return ctx.opening.run(String(record.target.tmdbId), async () => {
    signal.throwIfAborted();
    ctx.activeInspections++;
    try {
      const inspection = await inspectPickedRelease(ctx, input);
      if ('parts' in inspection) {
        const [own, ...others] = inspection.parts;
        try {
          signal.throwIfAborted();
          if (record.alsoSeasons) splitSeasonParts(ctx, record, others, info);
          // Kept right away, so that a cancel from here on also finds the torrent
          record.parts.push(own);
          ctx.deps.store.save();
        } catch (err) {
          if (signal.aborted) {
            await releaseTorrentPart(ctx, own.hash, partIndexes(own), record).catch(
              () => {}
            );
          }
          throw err;
        }
      }
      return inspection;
    } finally {
      ctx.activeInspections--;
    }
  });
}

/** Every season goes its own way from here, although they all come from one torrent. */
function splitSeasonParts(
  ctx: DownloadContext,
  record: DownloadRecord,
  parts: DownloadPart[],
  info: TitleInfo
): void {
  const isInstalled = (season: number | null) =>
    info.episodes.some((e) => e.seasonNumber === season && e.hasFile);
  const { alsoSeasons = [], ...shared } = record;
  delete record.alsoSeasons;
  record.replacing = isInstalled(record.season);
  alsoSeasons.forEach((season, i) => {
    const other: DownloadRecord = {
      ...shared,
      id: randomUUID(),
      season,
      parts: [parts[i]],
      replacing: isInstalled(season),
    };
    compareRecordWithWanted(other, info);
    ctx.deps.store.records.set(other.id, other);
    ctx.perform(other, (signal) => resumeCheckingRecord(ctx, other, signal));
  });
}

function checkCanRetry(ctx: DownloadContext, record: DownloadRecord): void {
  if (ctx.deps.store.records.get(record.id) !== record || ctx.cancellingIds.has(record.id)) {
    throw new DownloadNotFoundError('This download no longer exists');
  }
  if (ctx.replacingIds.has(record.id)) throw new Error('Another download is replacing it right now');
  if (record.step === 'importing') throw new Error('It is being added to the library right now');
}

export async function retryRecord(ctx: DownloadContext, record: DownloadRecord): Promise<void> {
  checkCanRetry(ctx, record);
  const isChecked = record.missing !== undefined || record.parts.length >= record.picks.length;
  const isDownloaded =
    isChecked &&
    record.parts.length > 0 &&
    record.parts.every(
      (p) =>
        p.imported ||
        (ctx.live.get(p.hash)?.torrent.progress ??
          ctx.torrents.find((t) => t.hash.toLowerCase() === p.hash.toLowerCase())?.progress) === 1
    );
  if (record.step === 'failed' && isDownloaded) {
    // Only the last step went wrong, so there is nothing to download again
    ctx.setStep(record, 'downloading');
    return;
  }
  // Only torrents that are gone have to be downloaded again
  const saved = new Set(record.parts);
  const known = new Set((await ctx.deps.qbit.getTorrents()).map((t) => t.hash.toLowerCase()));
  // A cancel, an import or another retry may have come in between
  checkCanRetry(ctx, record);
  record.parts = record.parts.filter(
    (p) => p.imported || !saved.has(p) || known.has(p.hash.toLowerCase())
  );
  Object.assign(record, { startedAt: Date.now(), subtitles: undefined, missing: undefined });
  ctx.setStep(record, 'checking');
  ctx.perform(record, (signal) => downloadRecordPicks(ctx, record, signal));
}

/** What Sonarr waits for because of this download. Null for the whole season, and for movies. */
function listOwnEpisodeIds({ season, picks, parts, follows, followsSeason }: DownloadRecord): number[] | null {
  if (season === null || followsSeason) return null;
  if (follows) return [...episodeIdsOf(parts), ...follows.episodeIds];
  return picks.some((p) => !p.episodes) ? null : episodeIdsOf(parts);
}

export async function cancelRecord(ctx: DownloadContext, record: DownloadRecord): Promise<void> {
  if (ctx.cancellingIds.has(record.id)) return;
  ctx.cancellingIds.add(record.id);
  let { parts } = record;
  try {
    // Sonarr and Radarr cannot stop in the middle, so its files are removed right after
    if (record.step === 'importing' && parts.some((p) => !p.imported)) {
      await ctx.tasks.get(record.id)?.done;
    }
    ({ parts } = record);
    await dropRecordTorrents(ctx, record);
    const { target, arrId, season, follows } = record;
    if (follows && arrId) await ctx.deps.importer.stopFollowing(arrId, follows.entries);
    if (parts.length > 0 || (season === null && arrId !== undefined)) {
      await ctx.deps.remover.cancelOwn(target, {
        arrId,
        season,
        episodeIds: listOwnEpisodeIds({ ...record, parts }),
        libraryFileIds: parts.flatMap((p) => p.libraryFileIds),
      });
    }
    ctx.drop(record);
  } catch (err) {
    // The card stays, so that it can be cancelled again
    record.parts = parts;
    const reason = err instanceof Error ? err.message : 'Something went wrong';
    ctx.setStep(record, 'failed', `This was not cancelled completely. ${reason}`);
    throw err;
  } finally {
    ctx.cancellingIds.delete(record.id);
  }
}

export async function forgetMatchingRecords(
  ctx: DownloadContext,
  target: DownloadTarget,
  season?: SeasonChoice,
  episodes: number[] | null = null
): Promise<void> {
  const isMatch = (record: DownloadRecord) =>
    isSameTitle(record.target, target) &&
    (season === undefined || isSameSeason(record, target, season, episodes));
  if (episodes) {
    // Only then it is known which files hold them
    const opening = ctx.list().filter((r) => r.step === 'checking' && isMatch(r));
    await Promise.all(opening.map((r) => ctx.tasks.get(r.id)?.done));
  }
  for (const record of ctx.list()) {
    if (!isMatch(record)) continue;
    // A cancel that is still running removes it by itself
    if (ctx.cancellingIds.has(record.id)) continue;
    ctx.cancellingIds.add(record.id);
    try {
      if (record.step === 'importing') await ctx.tasks.get(record.id)?.done;
      if (episodes && record.parts.length > 0) {
        await takeOutOverlappingEpisodes(ctx, record, episodes);
        continue;
      }
      await dropRecordTorrents(ctx, record);
      ctx.drop(record);
    } catch (err) {
      // Its task is over, so it must not look as if it still runs
      if (record.step === 'checking') ctx.setStep(record, 'failed', 'This was not removed completely');
      throw err;
    } finally {
      ctx.cancellingIds.delete(record.id);
    }
  }
}
