import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { useState } from 'react';
import type {
  ManagedSubtitleTrack,
  ManualSubtitleResult,
  SeriesSubtitleState,
  SeriesSubtitleTrack,
  SubtitleTargetQuery,
} from '../api/subtitlesApi';
import { subtitlesApi } from '../api/subtitlesApi';
import type { MediaItem } from '../types';
import { ApiError } from '../utils/apiError';

export type SubtitleScope = 'episode' | 'season' | 'all';

interface UseSubtitleActionsArgs {
  item: MediaItem;
  cardEpisodes?: string;
  season: number | undefined;
  jellyfinItemId: string | null;
  targetQuery: SubtitleTargetQuery | null;
  scope: SubtitleScope;
  isOpenRef: MutableRefObject<boolean>;
  activeItemIdRef: MutableRefObject<string | null>;
  scopeRef: MutableRefObject<SubtitleScope>;
  seasonRef: MutableRefObject<number | undefined>;
  canBatchScopeRef: MutableRefObject<boolean>;
  loadStateRef: MutableRefObject<() => Promise<void>>;
  loadSeriesStateRef: MutableRefObject<() => Promise<void>>;
  setTracks: Dispatch<SetStateAction<ManagedSubtitleTrack[]>>;
  setSeriesState: Dispatch<SetStateAction<SeriesSubtitleState | null>>;
  setResults: Dispatch<SetStateAction<ManualSubtitleResult[]>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setSearchError: Dispatch<SetStateAction<string | null>>;
  onChanged?: (jellyfinItemId: string) => void;
  onFailed: (item: MediaItem, reason: string) => void;
}

/** For the card of an AniList entry, whose series has other episodes too. */
export function listCardEpisodes({ entryId, episodes }: MediaItem): string | undefined {
  const listed = episodes?.filter((e) => !e.unlisted);
  if (!entryId || !listed?.length) return undefined;
  const inOrder = [...listed].sort((a, b) => (a.season ?? 1) - (b.season ?? 1) || a.number - b.number);
  const ranges: { season: number; from: number; to: number }[] = [];
  for (const { season = 1, number } of inOrder) {
    const last = ranges.at(-1);
    if (last?.season === season && number <= last.to + 1) last.to = number;
    else ranges.push({ season, from: number, to: number });
  }
  return ranges.map(({ season, from, to }) => `${season}:${from}-${to}`).join(',');
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

function patchSeriesHiddenCount(
  setSeriesState: Dispatch<SetStateAction<SeriesSubtitleState | null>>,
  signature: string,
  hiddenCount: number
) {
  setSeriesState(
    (prev) =>
      prev && {
        ...prev,
        tracks: prev.tracks.map((t) =>
          t.signature === signature ? { ...t, hiddenCount } : t
        ),
      }
  );
}

async function toggleSingleTrack(
  args: UseSubtitleActionsArgs,
  track: ManagedSubtitleTrack,
  nextEnabled: boolean,
  setTogglingKey: Dispatch<SetStateAction<string | null>>
) {
  const targetId = args.jellyfinItemId;
  if (!targetId) return;
  const nextHidden = !nextEnabled;
  setTogglingKey(track.trackKey);
  args.setTracks((prev) => prev.map((t) => (t.trackKey === track.trackKey ? { ...t, hidden: nextHidden } : t)));
  try {
    await subtitlesApi.setVisibility(targetId, track.trackKey, nextHidden);
    args.onChanged?.(targetId);
  } catch (err) {
    if (args.activeItemIdRef.current === targetId) {
      args.setTracks((prev) => prev.map((t) => (t.trackKey === track.trackKey ? { ...t, hidden: !nextHidden } : t)));
      args.setError(errorMessage(err, 'Could not change the subtitles'));
    }
  } finally {
    setTogglingKey(null);
  }
}

async function toggleSeriesTrack(
  args: UseSubtitleActionsArgs,
  track: SeriesSubtitleTrack,
  setTogglingSignature: Dispatch<SetStateAction<string | null>>
) {
  const seriesJellyfinId = args.item.jellyfinId;
  if (!seriesJellyfinId) return;
  const targetItemId = args.jellyfinItemId;
  const targetScope = args.scope;
  const targetSeason = args.season;
  const nextHidden = track.hiddenCount === 0;
  setTogglingSignature(track.signature);
  args.setError(null);
  patchSeriesHiddenCount(args.setSeriesState, track.signature, nextHidden ? track.episodeCount : 0);
  try {
    await subtitlesApi.setVisibilityBatch({
      seriesJellyfinId,
      season: targetScope === 'season' ? targetSeason : undefined,
      episodes: args.cardEpisodes,
      signature: track.signature,
      hidden: nextHidden,
    });
    await refreshSubtitleViews(args, targetItemId);
    if (targetItemId) args.onChanged?.(targetItemId);
  } catch (err) {
    const isSameView =
      args.isOpenRef.current &&
      args.activeItemIdRef.current === targetItemId &&
      args.scopeRef.current === targetScope &&
      args.seasonRef.current === targetSeason;
    if (isSameView) {
      patchSeriesHiddenCount(args.setSeriesState, track.signature, track.hiddenCount);
      args.setError(errorMessage(err, 'Could not change the subtitles'));
    }
  } finally {
    setTogglingSignature(null);
  }
}

async function deleteSingleTrack(
  args: UseSubtitleActionsArgs,
  track: ManagedSubtitleTrack,
  setDeletingKey: Dispatch<SetStateAction<string | null>>
) {
  const query = args.targetQuery;
  if (!query || !track.path) return;
  setDeletingKey(track.trackKey);
  args.setError(null);
  try {
    await subtitlesApi.remove(query, { language: track.language, forced: track.forced, hi: track.hi, path: track.path });
    if (args.activeItemIdRef.current === query.jellyfinItemId) await args.loadStateRef.current();
    args.onChanged?.(query.jellyfinItemId);
  } catch (err) {
    reportActionError(args, query.jellyfinItemId, err, 'Could not delete subtitle', args.setError);
  } finally {
    setDeletingKey(null);
  }
}

async function downloadCandidate(
  args: UseSubtitleActionsArgs,
  candidate: ManualSubtitleResult,
  setDownloadingId: Dispatch<SetStateAction<string | null>>
) {
  const query = args.targetQuery;
  if (!query) return;
  setDownloadingId(candidate.id);
  args.setSearchError(null);
  try {
    await subtitlesApi.download(query, {
      provider: candidate.provider,
      subtitle: candidate.subtitle,
      releaseInfo: candidate.releaseInfo,
      hi: candidate.hi,
      forced: candidate.forced,
    });
    await refreshSubtitleViews(args, query.jellyfinItemId);
    args.onChanged?.(query.jellyfinItemId);
  } catch (err) {
    await handleDownloadError(args, query.jellyfinItemId, candidate.id, err);
  } finally {
    setDownloadingId(null);
  }
}

/** Manages toggle, batch toggle, delete, and download mutations for SubtitlesModal. */
export function useSubtitleActions(args: UseSubtitleActionsArgs) {
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);
  const [togglingSignature, setTogglingSignature] = useState<string | null>(null);

  return {
    downloadingId,
    deletingKey,
    togglingSignature,
    handleToggleTrack: (track: ManagedSubtitleTrack, nextEnabled: boolean) => {
      if (!togglingKey) return toggleSingleTrack(args, track, nextEnabled, setTogglingKey);
      return Promise.resolve();
    },
    handleToggleSeriesTrack: (track: SeriesSubtitleTrack) => {
      if (!togglingSignature) return toggleSeriesTrack(args, track, setTogglingSignature);
      return Promise.resolve();
    },
    handleDeleteTrack: (track: ManagedSubtitleTrack) => {
      if (!deletingKey) return deleteSingleTrack(args, track, setDeletingKey);
      return Promise.resolve();
    },
    handleDownload: (candidate: ManualSubtitleResult) => {
      if (!downloadingId) return downloadCandidate(args, candidate, setDownloadingId);
      return Promise.resolve();
    },
  };
}

async function refreshSubtitleViews(args: UseSubtitleActionsArgs, targetId: string | null) {
  const refreshes: Promise<void>[] = [];
  if (args.canBatchScopeRef.current && args.scopeRef.current !== 'episode') {
    refreshes.push(args.loadSeriesStateRef.current());
  }
  if (targetId && args.activeItemIdRef.current === targetId) {
    refreshes.push(args.loadStateRef.current());
  }
  await Promise.all(refreshes);
}

function reportActionError(
  args: UseSubtitleActionsArgs,
  targetId: string,
  err: unknown,
  fallback: string,
  setLocalError: Dispatch<SetStateAction<string | null>>
) {
  const message = errorMessage(err, fallback);
  if (!args.isOpenRef.current) {
    args.onFailed(args.item, message);
  } else if (args.activeItemIdRef.current === targetId) {
    setLocalError(message);
  }
}

async function handleDownloadError(
  args: UseSubtitleActionsArgs,
  targetId: string,
  candidateId: string,
  err: unknown
) {
  reportActionError(args, targetId, err, 'Could not download subtitle', args.setSearchError);
  if (
    args.isOpenRef.current &&
    args.activeItemIdRef.current === targetId &&
    err instanceof ApiError &&
    err.status === 422
  ) {
    args.setResults((prev) =>
      prev.map((r) => (r.id === candidateId ? { ...r, wrong: true } : r))
    );
    await args.loadStateRef.current();
  }
}
