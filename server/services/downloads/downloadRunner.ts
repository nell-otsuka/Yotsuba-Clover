import { randomUUID } from 'node:crypto';
import type { DownloadPart, DownloadPick, DownloadRecord, DownloadStep } from '../../store/downloadStore.js';
import type { DownloadTarget, TitleInfo } from './arrTitles.js';
import {
  compareRecordWithWanted,
  findPickedReleases,
} from './downloadInspection.js';
import type { InspectionContext } from './downloadInspection.js';
import {
  dropRecordTorrents,
  isSameSeason,
  makeRoomForRecord,
  releaseTorrentPart,
} from './downloadStorage.js';
import {
  episodeIdsOf,
  isSameTitle,
  NOT_LISTED,
  partIndexes,
  toSavedReleaseRef,
} from './downloadTypes.js';
import type { Inspection, PickedRelease, StartOptions } from './downloadTypes.js';
import type { SeasonChoice } from './releaseReader.js';
import type { ReleaseSearch } from './releaseSearch.js';

export interface TakeReleaseInput {
  record: DownloadRecord;
  pick: DownloadPick;
  found: PickedRelease;
  info: TitleInfo;
  signal: AbortSignal;
}

export interface RunnerContext {
  inspection: InspectionContext;
  inspect: (input: TakeReleaseInput) => Promise<Inspection>;
  setStep: (record: DownloadRecord, step: DownloadStep, reason?: string) => void;
  perform: (record: DownloadRecord, work: (signal: AbortSignal) => Promise<void>) => void;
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
  ctx: RunnerContext,
  record: DownloadRecord,
  signal: AbortSignal
): Promise<void> {
  const { storage } = ctx.inspection;
  const { info, picked } = await findPickedReleases(storage.deps.search, record, signal);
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
  ctx: RunnerContext,
  record: DownloadRecord,
  signal: AbortSignal
): Promise<void> {
  const { storage } = ctx.inspection;
  await makeRoomForRecord(storage, record, signal);
  for (const part of record.parts) {
    if (part.imported) continue;
    await storage.deps.qbit.start(part.hash);
    signal.throwIfAborted();
  }
  // Nobody waits for the next special
  if (record.season && record.arrId) {
    const follows = await storage.deps.importer.followUpcoming(record.arrId, record.season);
    if (follows) record.followsSeason = true;
    signal.throwIfAborted();
  }
  ctx.setStep(record, 'waiting');
}

export async function resumeCheckingRecord(
  ctx: RunnerContext,
  record: DownloadRecord,
  signal: AbortSignal
): Promise<void> {
  const { storage } = ctx.inspection;
  signal.throwIfAborted();
  if (record.season === null && !record.arrId) {
    record.arrId = await storage.deps.titles.addMovie(record.target);
    storage.deps.store.save();
    signal.throwIfAborted();
  }
  await beginRecordDownload(ctx, record, signal);
}

/** Seasons of one series can be in the same torrent, so they open it one after another. */
export function takePickedRelease(
  ctx: RunnerContext,
  input: TakeReleaseInput
): Promise<Inspection> {
  const { record, info, signal } = input;
  return ctx.inspection.opening.run(String(record.target.tmdbId), async () => {
    signal.throwIfAborted();
    ctx.inspection.beginInspection();
    try {
      const inspection = await ctx.inspect(input);
      if ('parts' in inspection) {
        const [own, ...others] = inspection.parts;
        try {
          signal.throwIfAborted();
          if (record.alsoSeasons) splitSeasonParts(ctx, record, others, info);
          await addPartToRecord(ctx, record, own, signal);
        } catch (err) {
          if (signal.aborted) {
            await releaseTorrentPart(ctx.inspection.storage, own.hash, partIndexes(own), record).catch(
              () => {}
            );
          }
          throw err;
        }
      }
      return inspection;
    } finally {
      ctx.inspection.endInspection();
    }
  });
}

/** Every season goes its own way from here, although they all come from one torrent. */
function splitSeasonParts(
  ctx: RunnerContext,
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
    ctx.inspection.storage.deps.store.records.set(other.id, other);
    ctx.perform(other, (signal) => resumeCheckingRecord(ctx, other, signal));
  });
}

async function addPartToRecord(
  ctx: RunnerContext,
  record: DownloadRecord,
  part: DownloadPart,
  signal: AbortSignal
): Promise<void> {
  const { storage } = ctx.inspection;
  signal.throwIfAborted();
  // Kept right away, so that a cancel from here on also finds the torrent
  record.parts.push(part);
  storage.deps.store.save();
  if (record.season === null) {
    record.arrId ??= await storage.deps.titles.addMovie(record.target);
    storage.deps.store.save();
    signal.throwIfAborted();
  }
}

export async function retryRecord(ctx: RunnerContext, record: DownloadRecord): Promise<void> {
  const { storage } = ctx.inspection;
  if (record.step === 'importing') throw new Error('It is being added to the library right now');
  const isChecked = record.missing !== undefined || record.parts.length >= record.picks.length;
  const torrents = storage.getTorrents();
  const isDownloaded =
    isChecked &&
    record.parts.length > 0 &&
    record.parts.every(
      (p) =>
        p.imported ||
        (storage.live.get(p.hash)?.torrent.progress ??
          torrents.find((t) => t.hash.toLowerCase() === p.hash.toLowerCase())?.progress) === 1
    );
  if (record.step === 'failed' && isDownloaded) {
    // Only the last step went wrong, so there is nothing to download again
    ctx.setStep(record, 'downloading');
    return;
  }
  storage.tasks.get(record.id)?.controller.abort();
  // Only torrents that are gone have to be downloaded again
  const known = new Set((await storage.deps.qbit.getTorrents()).map((t) => t.hash.toLowerCase()));
  record.parts = record.parts.filter((p) => p.imported || known.has(p.hash.toLowerCase()));
  Object.assign(record, { startedAt: Date.now(), subtitles: undefined, missing: undefined });
  ctx.setStep(record, 'checking');
  ctx.perform(record, (signal) => downloadRecordPicks(ctx, record, signal));
}

export async function cancelRecord(ctx: RunnerContext, record: DownloadRecord): Promise<void> {
  const { storage } = ctx.inspection;
  if (storage.cancellingIds.has(record.id)) return;
  storage.cancellingIds.add(record.id);
  let { parts } = record;
  try {
    // Sonarr and Radarr cannot stop in the middle, so its files are removed right after
    if (record.step === 'importing' && parts.some((p) => !p.imported)) {
      await storage.tasks.get(record.id)?.done;
    }
    ({ parts } = record);
    await dropRecordTorrents(storage, record);
    const { target, arrId, season, followsSeason } = record;
    if (parts.length > 0 || (season === null && arrId !== undefined)) {
      const isWhole = followsSeason || record.picks.some((p) => !p.episodes);
      await storage.deps.remover.cancelOwn(target, {
        arrId,
        season,
        episodeIds: season === null || isWhole ? null : episodeIdsOf(parts),
        libraryFileIds: parts.flatMap((p) => p.libraryFileIds),
      });
    }
    storage.drop(record);
  } catch (err) {
    // The card stays, so that it can be cancelled again
    record.parts = parts;
    const reason = err instanceof Error ? err.message : 'Something went wrong';
    ctx.setStep(record, 'failed', `This was not cancelled completely. ${reason}`);
    throw err;
  } finally {
    storage.cancellingIds.delete(record.id);
  }
}

export async function forgetMatchingRecords(
  ctx: RunnerContext,
  target: DownloadTarget,
  season?: SeasonChoice,
  episodes: number[] | null = null
): Promise<void> {
  const { storage } = ctx.inspection;
  for (const record of storage.list()) {
    if (!isSameTitle(record.target, target)) continue;
    if (season !== undefined && !isSameSeason(record, target, season, episodes)) continue;
    if (record.step === 'importing') await storage.tasks.get(record.id)?.done;
    await dropRecordTorrents(storage, record);
    storage.drop(record);
  }
}
