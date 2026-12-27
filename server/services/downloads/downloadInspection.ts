import type { DownloadPick, DownloadRecord } from '../../store/downloadStore.js';
import type { KeyedQueue } from '../../utils/keyedQueue.js';
import { UnreachableError } from '../arrRequest.js';
import type { QbitFileDto } from '../qbitClient.js';
import type { ArrTitles, DownloadTarget, ParsedRelease, TitleInfo } from './arrTitles.js';
import {
  filesOfOtherRecords,
  measureRoomForMatches,
  releaseTorrentPart,
} from './downloadStorage.js';
import type { StorageContext } from './downloadStorage.js';
import {
  bytesOf,
  CONTENTS_KEPT_MS,
  GB,
  listFileEpisodes,
  NOT_LISTED,
  ReleaseNotFoundError,
  toFallbackResult,
  toGB,
  toRelease,
  uniqueNumbers,
  wantedOf,
} from './downloadTypes.js';
import type {
  Inspection,
  PickedRelease,
  ReleaseContents,
  SeasonMatch,
} from './downloadTypes.js';
import type { IndexerResult } from './prowlarrClient.js';
import { DISK_RESERVE_GB, formatGB } from './releaseRanking.js';
import { hasAired } from './releaseReader.js';
import type { Release } from './releaseReader.js';
import type { ReleaseSearch } from './releaseSearch.js';
import { matchFiles } from './torrentFiles.js';

export interface InspectionContext {
  storage: StorageContext;
  opening: KeyedQueue;
  contents: Map<string, { at: number; found: ReleaseContents }>;
  beginInspection: () => void;
  endInspection: () => void;
  freeGB: () => number | null;
}

interface MatchFilesInput {
  files: QbitFileDto[];
  release: Release;
  info: TitleInfo;
  target: DownloadTarget;
  seasons: (number | null)[];
  episodes: number[] | null;
}

/** Episodes that none of the releases had can be picked again right away. */
export function compareRecordWithWanted(record: DownloadRecord, info: TitleInfo): void {
  const found = listFileEpisodes(record.parts);
  const isWhole = Boolean(record.season) && record.picks.some((p) => !p.episodes);
  const wanted = isWhole
    ? info.episodes
        .filter((e) => e.seasonNumber === record.season && hasAired(e))
        .map((e) => e.episodeNumber)
    : wantedOf(record);
  record.missing = uniqueNumbers(wanted.filter((n) => !found.includes(n)));
  if (record.missing.length > 0) record.episodes = found;
}

/** What was picked is known from the last search, or found again after a restart. */
export async function findPickedReleases(
  search: ReleaseSearch,
  record: DownloadRecord,
  signal: AbortSignal
): Promise<{ info: TitleInfo; picked: Map<string, PickedRelease> }> {
  const season = record.alsoSeasons ? 'all' : record.season;
  const picked = new Map<string, PickedRelease>();
  const open = record.picks.filter(
    (pick) => !record.parts.some((p) => p.release.id === pick.releaseId)
  );
  const collect = () => {
    for (const { releaseId } of open) {
      const release = search.findRelease(releaseId, season);
      const result = search.findResult(releaseId, season);
      if (release && result) picked.set(releaseId, { release, result });
    }
    return picked.size === open.length;
  };
  if (collect()) return { info: await search.describe(record.target), picked };

  const { info } = await search.search(record.target, season, {
    signal,
    fresh: true,
    specials: season === 0 ? wantedOf(record) : undefined,
  });
  if (!collect()) {
    for (const { releaseId, release } of open) {
      const result = release && toFallbackResult(release);
      if (result && !picked.has(releaseId)) {
        picked.set(releaseId, { release: toRelease(release), result });
      }
    }
  }
  return { info, picked };
}

async function openTorrentForInspection(
  storage: StorageContext,
  result: IndexerResult,
  info: TitleInfo,
  signal: AbortSignal,
  record?: DownloadRecord
): Promise<{ hash: string; files: QbitFileDto[] }> {
  return storage.deps.inspector.inspect(result, {
    savePath: await storage.deps.importer.findSaveFolder(info.source),
    isShared: (hash) => filesOfOtherRecords(storage.list(), hash, record).size > 0,
    signal,
  });
}

/** Finds the files of each season, or only those of some episodes. */
async function matchFilesForSeasons(
  titlesClient: Pick<ArrTitles, 'parse' | 'describeSpecials'>,
  input: MatchFilesInput
): Promise<SeasonMatch[]> {
  const parsed = new Map<string, Promise<ParsedRelease>>();
  const titles: Pick<ArrTitles, 'parse'> = {
    parse: (source, name) => {
      const known = parsed.get(name) ?? titlesClient.parse(source, name);
      parsed.set(name, known);
      return known;
    },
  };
  const matches: SeasonMatch[] = [];
  for (const season of input.seasons) {
    const specials =
      season === 0
        ? await titlesClient.describeSpecials(input.target, input.info, input.episodes ?? [])
        : undefined;
    const wanted = input.info.episodes.filter(
      (e) => e.seasonNumber === season && (!input.episodes || input.episodes.includes(e.episodeNumber))
    );
    const episodeIds = new Set(wanted.map((e) => e.id));
    const request = { info: input.info, season, episodeIds, release: input.release, specials };
    matches.push({ season, ...(await matchFiles(input.files, request, titles)) });
  }
  return matches;
}

function refuseMatches(
  freeGB: number | null,
  matches: { season: number | null; files: unknown[]; contains: string }[],
  needsGB: number,
  roomGB: number,
  episodes: number[] | null
): string | null {
  const missing = matches.find((m) => m.files.length === 0);
  if (missing) {
    const { season, contains } = missing;
    if (season === 0) return 'It is not sure which file is this special. Try another release.';
    if (episodes) return 'The chosen episodes are not in this release';
    return `This release contains ${contains}, not ${season === null ? 'this movie' : `Season ${season}`}`;
  }
  if (freeGB === null || needsGB + DISK_RESERVE_GB <= freeGB + roomGB) return null;
  const free = `${formatGB(freeGB + roomGB)} is free`;
  return `This release needs ${formatGB(needsGB)}, ${free}${roomGB > 0 ? ' without the old files' : ''}`;
}

/** Opens a torrent and keeps it only when the right files are inside and fit on the disk. */
export async function inspectPickedRelease(
  ctx: InspectionContext,
  input: {
    record: DownloadRecord;
    pick: DownloadPick;
    found: PickedRelease;
    info: TitleInfo;
    signal: AbortSignal;
  }
): Promise<Inspection> {
  const { record, pick, found: { release, result }, info, signal } = input;
  let opened: { hash: string; files: QbitFileDto[] };
  try {
    opened = await openTorrentForInspection(ctx.storage, result, info, signal, record);
  } catch (err) {
    signal.throwIfAborted();
    if (err instanceof UnreachableError) throw err;
    return { refusal: err instanceof Error ? err.message : 'The torrent could not be opened' };
  }

  const { hash, files } = opened;
  let indexesToRelease: number[] = [];
  try {
    const seasons = [record.season, ...(record.alsoSeasons ?? [])];
    const matches = await matchFilesForSeasons(ctx.storage.deps.titles, {
      files,
      release,
      info,
      target: record.target,
      seasons,
      episodes: pick.episodes,
    });
    signal.throwIfAborted();

    const needsGB = bytesOf(matches.flatMap((m) => m.files)) / GB;
    const roomGB = await measureRoomForMatches(ctx.storage, record, matches);
    signal.throwIfAborted();
    const refusal = refuseMatches(ctx.freeGB(), matches, needsGB, roomGB, pick.episodes);
    if (refusal) {
      await releaseTorrentPart(ctx.storage, hash, [], record);
      return { refusal };
    }
    const chosen = matches.flatMap((m) => [...m.files.map((f) => f.index), ...m.subtitleIndexes]);
    const others = filesOfOtherRecords(ctx.storage.list(), hash, record);
    const unwanted = files
      .filter((f) => f.progress < 1)
      .map((f) => f.index)
      .filter((index) => !chosen.includes(index) && !others.has(index));
    await ctx.storage.deps.qbit.setWanted(hash, unwanted, false);
    indexesToRelease = chosen;
    await ctx.storage.deps.qbit.setWanted(hash, chosen, true);
    signal.throwIfAborted();
    return {
      parts: matches.map((match) => ({
        hash,
        release,
        files: match.files,
        subtitleIndexes: match.subtitleIndexes,
        imported: false,
        libraryFileIds: [],
      })),
    };
  } catch (err) {
    await releaseTorrentPart(ctx.storage, hash, indexesToRelease, record).catch(() => {});
    throw err;
  }
}

/** Opens a release that a recent search found, to choose from the episodes inside. */
export async function readReleaseContentsPreview(
  ctx: InspectionContext,
  target: DownloadTarget,
  season: number,
  releaseId: string,
  signal: AbortSignal
): Promise<ReleaseContents> {
  const { search, titles } = ctx.storage.deps;
  const release = search.findRelease(releaseId, season);
  const result = search.findResult(releaseId, season);
  if (!release || !result) throw new ReleaseNotFoundError(NOT_LISTED);
  for (const [key, { at }] of ctx.contents) {
    if (Date.now() - at > CONTENTS_KEPT_MS) ctx.contents.delete(key);
  }
  const key = `${releaseId}:${season}`;
  const known = ctx.contents.get(key);
  if (known) return known.found;

  const info = await search.describe(target);
  return ctx.opening.run(String(target.tmdbId), async () => {
    signal.throwIfAborted();
    ctx.beginInspection();
    try {
      const { hash, files } = await openTorrentForInspection(ctx.storage, result, info, signal);
      let match: SeasonMatch;
      try {
        const episodes = season === 0 ? release.episodes : null;
        [match] = await matchFilesForSeasons(titles, {
          files,
          release,
          info,
          target,
          seasons: [season],
          episodes,
        });
      } finally {
        await releaseTorrentPart(ctx.storage, hash, []);
      }
      const found: ReleaseContents = {
        files: match.files
          .map((f) => ({ episodes: f.episodes, sizeGB: toGB(f.sizeBytes) }))
          .sort((a, b) => a.episodes[0] - b.episodes[0]),
        unknown: match.unknown.map((f) => ({
          name: f.name.split('/').pop()!,
          sizeGB: toGB(f.size),
        })),
      };
      ctx.contents.set(key, { at: Date.now(), found });
      return found;
    } finally {
      ctx.endInspection();
    }
  });
}
