import path from 'node:path';
import { isMovieFormat } from '../arrRequest.js';
import type { ArrSource } from '../arrRequest.js';
import type { BazarrClient, EpisodeNumber } from '../bazarrClient.js';
import type { ArrTitles } from '../downloads/arrTitles.js';
import type { JellyfinClient, JellyfinItemDto } from '../jellyfinClient.js';
import { subtitleFileKey } from './subtitleGuard.js';
import type { SubtitleGuard } from './subtitleGuard.js';
import { candidateKey, externalSubtitleKeys } from './subtitleTracks.js';
import type { MediaFormat } from './subtitleTracks.js';
import { formatSubtitleLabel } from './trackLabel.js';
import type { SubtitleFitStore } from '../../store/subtitleFitStore.js';
import { subtitleTrackKey } from '../../store/subtitleVisibilityStore.js';
import type { SubtitleVisibilityStore } from '../../store/subtitleVisibilityStore.js';

export interface SubtitlesOpsDeps {
  bazarr: BazarrClient;
  titles: ArrTitles;
  jellyfin: JellyfinClient;
  subtitleVisibility: SubtitleVisibilityStore;
  subtitleFits?: SubtitleFitStore;
  subtitleGuard?: SubtitleGuard;
  pollIntervalMs: number;
  downloadWaitMs: number;
  deleteWaitMs: number;
}

export interface SubtitleSession {
  userId: string;
  jellyfinToken: string;
}

export class SubtitleOperationError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
  }
}

export interface DownloadSubtitleInput {
  tmdbId: number;
  format: MediaFormat;
  jellyfinItemId: string;
  episode?: EpisodeNumber;
  provider: string;
  subtitle: string;
  releaseInfo: string;
  hi: boolean;
  forced: boolean;
}

export interface DeleteSubtitleInput {
  tmdbId: number;
  format: MediaFormat;
  jellyfinItemId: string;
  episode?: EpisodeNumber;
  language: string;
  forced: boolean;
  hi: boolean;
  path: string;
}

async function resolveArrTarget(
  titles: ArrTitles,
  tmdbId: number,
  format: MediaFormat
): Promise<{ source: ArrSource; arrId: number } | null> {
  const source: ArrSource = isMovieFormat(format) ? 'radarr' : 'sonarr';
  const found = await titles.findExisting(source, tmdbId);
  return found ? { source, arrId: found.id } : null;
}

async function requireArrTarget(
  titles: ArrTitles,
  tmdbId: number,
  format: MediaFormat
): Promise<{ source: ArrSource; arrId: number }> {
  const arrTarget = await resolveArrTarget(titles, tmdbId, format);
  if (!arrTarget) {
    throw new SubtitleOperationError(
      404,
      'Sonarr or Radarr does not know this title yet. Try again later.'
    );
  }
  return arrTarget;
}

function fileBasename(filePath: string): string {
  return path.basename(filePath.replace(/\\/g, '/')).toLowerCase();
}

/** The text of every SRT file beside a video, so a download that does not fit can be undone. */
async function readSubtitleFiles(
  jellyfin: JellyfinClient,
  token: string,
  item: JellyfinItemDto
): Promise<Map<string, string>> {
  const texts = new Map<string, string>();
  const source = item.MediaSources?.[0];
  for (const s of source?.MediaStreams || []) {
    if (s.Type !== 'Subtitle' || !s.IsExternal || !/\.srt$/i.test(s.Path || '')) continue;
    const text = await jellyfin
      .getSubtitleText(token, item.Id, source!.Id || item.Id, s.Index, 'srt')
      .catch(() => '');
    if (text) texts.set(subtitleTrackKey(s), text);
  }
  return texts;
}

async function waitForSubtitleTrackChange(
  jellyfin: JellyfinClient,
  session: SubtitleSession,
  itemId: string,
  matches: (externalKeys: Set<string>) => boolean,
  opts: { pollIntervalMs: number; maxWaitMs: number }
): Promise<boolean> {
  const startedAt = Date.now();
  const reRefreshAt = startedAt + Math.floor(opts.maxWaitMs / 2);
  let refreshedAgain = false;

  while (Date.now() - startedAt < opts.maxWaitMs) {
    try {
      const current = await jellyfin.getItem(session.userId, session.jellyfinToken, itemId);
      if (matches(externalSubtitleKeys(current))) return true;
    } catch {
      // Keep polling briefly while Jellyfin refreshes the item
    }
    if (!refreshedAgain && Date.now() >= reRefreshAt) {
      refreshedAgain = true;
      await jellyfin.refreshItem(session.jellyfinToken, itemId);
    }
    const remaining = opts.maxWaitMs - (Date.now() - startedAt);
    if (remaining <= 0) break;
    await new Promise((resolve) => setTimeout(resolve, Math.min(opts.pollIntervalMs, remaining)));
  }
  return false;
}

export async function loadSubtitleState(
  deps: SubtitlesOpsDeps,
  session: SubtitleSession,
  input: { tmdbId: number; format: MediaFormat; jellyfinItemId: string; episode?: EpisodeNumber }
) {
  const { bazarr, titles, jellyfin, subtitleVisibility, subtitleFits } = deps;
  const [providers, jfItem, arrTarget] = await Promise.all([
    bazarr.getProviders().catch(() => []),
    jellyfin.getItem(session.userId, session.jellyfinToken, input.jellyfinItemId),
    resolveArrTarget(titles, input.tmdbId, input.format).catch(() => null),
  ]);
  const bazarrSubs = arrTarget
    ? (
        await bazarr
          .getVideoSubtitles(arrTarget.source, arrTarget.arrId, input.episode)
          .catch(() => ({ subtitles: [] }))
      ).subtitles
    : [];
  const bazarrByFile = new Map(
    bazarrSubs.filter((s) => Boolean(s.path)).map((s) => [fileBasename(s.path!), s])
  );
  const streams = jfItem?.MediaSources?.[0]?.MediaStreams || [];
  const tracks = streams
    .filter((s) => s.Type === 'Subtitle')
    .map((s) => {
      const trackKey = subtitleTrackKey(s);
      const isExternal = Boolean(s.IsExternal);
      const matched = isExternal && s.Path ? bazarrByFile.get(fileBasename(s.Path)) : undefined;
      const fit = subtitleFits?.get(input.jellyfinItemId, trackKey);
      return {
        index: s.Index,
        trackKey,
        label: formatSubtitleLabel(s, fit).label,
        fit: fit?.status ?? null,
        language: (matched?.code2 || s.Language || 'und').toLowerCase(),
        codec: (s.Codec || 'srt').toLowerCase(),
        isExternal,
        hidden: subtitleVisibility.isHidden(input.jellyfinItemId, trackKey),
        forced: Boolean(matched?.forced ?? s.IsForced),
        hi: Boolean(matched?.hi ?? s.IsHearingImpaired),
        path: matched?.path || null,
      };
    });
  return { providers, tracks };
}

export async function searchManualSubtitles(
  deps: SubtitlesOpsDeps,
  input: { tmdbId: number; format: MediaFormat; episode?: EpisodeNumber; jellyfinItemId: string }
) {
  const arrTarget = await requireArrTarget(deps.titles, input.tmdbId, input.format);
  const [results, providers] = await Promise.all([
    deps.bazarr.searchManualSubtitles(arrTarget.source, arrTarget.arrId, input.episode),
    deps.bazarr.getProviders().catch(() => []),
  ]);
  return {
    results: results
      .map((r) => ({
        ...r,
        wrong:
          deps.subtitleFits?.isRejected(input.jellyfinItemId, candidateKey(r.provider, r.releaseInfo)) ??
          false,
      }))
      .sort((a, b) => Number(a.wrong) - Number(b.wrong)),
    providers,
  };
}

async function snapshotBeforeDownload(
  deps: SubtitlesOpsDeps,
  session: SubtitleSession,
  input: DownloadSubtitleInput
) {
  const beforeItem = input.jellyfinItemId
    ? await deps.jellyfin
        .getItem(session.userId, session.jellyfinToken, input.jellyfinItemId)
        .catch(() => null)
    : null;
  const beforeKeys = beforeItem ? externalSubtitleKeys(beforeItem) : null;
  const hasMatchingSlot = Boolean(
    beforeItem?.MediaSources?.[0]?.MediaStreams?.some(
      (s) =>
        s.Type === 'Subtitle' &&
        Boolean(s.IsExternal) &&
        Boolean(s.IsForced) === input.forced &&
        Boolean(s.IsHearingImpaired) === input.hi
    )
  );
  const beforeTexts =
    beforeItem && deps.subtitleGuard
      ? await readSubtitleFiles(deps.jellyfin, session.jellyfinToken, beforeItem)
      : new Map<string, string>();
  return { beforeKeys, hasMatchingSlot, beforeTexts };
}

async function verifyDownloadedSubtitle(
  deps: SubtitlesOpsDeps,
  session: SubtitleSession,
  arrTarget: { source: ArrSource; arrId: number },
  input: DownloadSubtitleInput,
  beforeTexts: Map<string, string>
): Promise<void> {
  if (!input.jellyfinItemId || !deps.subtitleGuard) return;
  const file = await deps.bazarr.findNewestDownload(
    arrTarget.source,
    arrTarget.arrId,
    input.episode
  );
  if (!file) return;
  const fit = await deps.subtitleGuard.checkFile(input.jellyfinItemId, file);
  if (fit !== 'wrong') return;

  deps.subtitleFits?.reject(input.jellyfinItemId, candidateKey(input.provider, input.releaseInfo));
  const before = beforeTexts.get(subtitleFileKey(file));
  if (before) await deps.bazarr.restoreSubtitleFile(file, before);
  else await deps.bazarr.deleteSubtitleFile(file);
  await deps.jellyfin.refreshItem(session.jellyfinToken, input.jellyfinItemId);
  throw new SubtitleOperationError(
    422,
    before
      ? 'This subtitle is for another version or film. Your previous one was kept.'
      : 'This subtitle is for another version or film, so it was removed.'
  );
}

export async function downloadManualSubtitle(
  deps: SubtitlesOpsDeps,
  session: SubtitleSession,
  input: DownloadSubtitleInput
): Promise<void> {
  const arrTarget = await requireArrTarget(deps.titles, input.tmdbId, input.format);
  const { beforeKeys, hasMatchingSlot, beforeTexts } = await snapshotBeforeDownload(
    deps,
    session,
    input
  );
  await deps.bazarr.downloadManualSubtitle(arrTarget.source, arrTarget.arrId, input.episode, {
    provider: input.provider,
    subtitle: input.subtitle,
    hi: input.hi,
    forced: input.forced,
  });
  if (input.jellyfinItemId) {
    await deps.jellyfin.refreshItem(session.jellyfinToken, input.jellyfinItemId);
    if (beforeKeys !== null) {
      await waitForSubtitleTrackChange(
        deps.jellyfin,
        session,
        input.jellyfinItemId,
        (keys) => keys.size > beforeKeys.size || Array.from(keys).some((key) => !beforeKeys.has(key)),
        {
          pollIntervalMs: deps.pollIntervalMs,
          maxWaitMs: hasMatchingSlot ? Math.min(deps.downloadWaitMs, 2_500) : deps.downloadWaitMs,
        }
      );
    }
  }
  await verifyDownloadedSubtitle(deps, session, arrTarget, input, beforeTexts);
}

export async function deleteExternalSubtitle(
  deps: SubtitlesOpsDeps,
  session: SubtitleSession,
  input: DeleteSubtitleInput
): Promise<void> {
  const arrTarget = await requireArrTarget(deps.titles, input.tmdbId, input.format);
  await deps.bazarr.deleteExternalSubtitle(arrTarget.source, arrTarget.arrId, input.episode, {
    language: input.language,
    forced: input.forced,
    hi: input.hi,
    path: input.path,
  });
  if (!input.jellyfinItemId) return;
  const fileBase = fileBasename(input.path);
  if (fileBase) deps.subtitleVisibility.setHidden(input.jellyfinItemId, `ext:${fileBase}`, false);
  await deps.jellyfin.refreshItem(session.jellyfinToken, input.jellyfinItemId);
  if (fileBase) {
    const targetKey = `ext:${fileBase}`;
    await waitForSubtitleTrackChange(
      deps.jellyfin,
      session,
      input.jellyfinItemId,
      (keys) => !keys.has(targetKey),
      { pollIntervalMs: deps.pollIntervalMs, maxWaitMs: deps.deleteWaitMs }
    );
  }
}
