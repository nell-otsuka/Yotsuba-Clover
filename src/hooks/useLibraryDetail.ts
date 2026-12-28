import type { MutableRefObject } from 'react';
import { useCallback, useRef } from 'react';
import type { ItemDetailResponse, TmdbDetailResponse } from '../api/libraryApi';
import { libraryApi } from '../api/libraryApi';
import type { EpisodeItem, MediaItem } from '../types';
import { keepEpisodeProgress, pickWatchFields } from '../utils/watchProgress';
import type { WatchSaveGuard } from '../utils/watchSaveGuard';
import { isNoAnswer, LIBRARY_RETRY_MS } from './useLibraryLoader';

function mergeEpisodesFromDetails(
  item: MediaItem,
  jfDetail: ItemDetailResponse | null,
  tmdbDetail: TmdbDetailResponse | null,
  noAnswer: boolean
): EpisodeItem[] | undefined {
  if (!jfDetail || jfDetail.episodes.length === 0) {
    if (noAnswer) return item.episodes;
    return tmdbDetail?.episodes.length ? tmdbDetail.episodes : (item.episodes ?? []);
  }
  if (!tmdbDetail || tmdbDetail.episodes.length === 0) return jfDetail.episodes;

  const epKey = (ep: EpisodeItem) => `${ep.season ?? 1}:${ep.number}`;
  const installedByKey = new Map(jfDetail.episodes.map((ep) => [epKey(ep), ep]));
  const merged = tmdbDetail.episodes.map((tmdbEp) => {
    const jfEp = installedByKey.get(epKey(tmdbEp));
    if (!jfEp) return tmdbEp;
    return {
      ...tmdbEp,
      ...jfEp,
      specialKind: jfEp.specialKind ?? tmdbEp.specialKind,
      displaySeason: jfEp.displaySeason ?? tmdbEp.displaySeason,
      afterEpisode: jfEp.afterEpisode ?? tmdbEp.afterEpisode,
    };
  });
  const seenKeys = new Set(merged.map(epKey));
  for (const jfEp of jfDetail.episodes) {
    if (!seenKeys.has(epKey(jfEp))) merged.push(jfEp);
  }
  return merged;
}

function buildDetailWatchPatch(
  current: MediaItem,
  jfDetail: ItemDetailResponse | null,
  keepsLocal: boolean
): Partial<MediaItem> {
  if (keepsLocal) return pickWatchFields(current);
  if (!jfDetail) return {};
  return {
    watched: jfDetail.watched,
    resumeMinutes: jfDetail.resumeMinutes,
    resumeRuntimeMin: jfDetail.resumeRuntimeMin,
    resumeSeason: jfDetail.resumeSeason,
    resumeEpisode: jfDetail.resumeEpisode,
    lastPlayedAt: jfDetail.lastPlayedAt,
    nextMissing: jfDetail.nextMissing,
    rewatch: jfDetail.rewatch,
  };
}

function buildDetailStructurePatch(
  item: MediaItem,
  tmdbDetail: TmdbDetailResponse
): Partial<MediaItem> {
  const runtimeMin = item.jellyfinId
    ? item.runtimeMin || tmdbDetail.runtimeMin || 0
    : (tmdbDetail.runtimeMin ?? (item.runtimeMin || 0));
  return {
    seasons: tmdbDetail.seasons ?? item.seasons,
    seasonsCount: tmdbDetail.seasonsCount ?? item.seasonsCount,
    joined: tmdbDetail.seasonsCount === undefined ? item.joined : tmdbDetail.joined,
    episodesCount: tmdbDetail.episodesCount ?? item.episodesCount,
    runtimeMin,
    rating: tmdbDetail.rating,
    ratingVotes: tmdbDetail.ratingVotes,
  };
}

function buildDetailTextPatch(
  item: MediaItem,
  tmdbDetail: TmdbDetailResponse
): Partial<MediaItem> {
  return {
    releaseDate: tmdbDetail.releaseDate || item.releaseDate || '',
    releaseStatus: tmdbDetail.releaseStatus || item.releaseStatus,
    studio: item.studio || tmdbDetail.studio,
    studios: tmdbDetail.studios?.length ? tmdbDetail.studios : item.studios,
    ...(tmdbDetail.genres.length
      ? { genres: tmdbDetail.genres, tmdbGenres: tmdbDetail.tmdbGenres }
      : {}),
  };
}

function buildDetailDisplayPatch(
  item: MediaItem,
  tmdbDetail: TmdbDetailResponse
): Partial<MediaItem> {
  return {
    cast: item.cast.length > 0 ? item.cast : tmdbDetail.cast || [],
    year: item.year || tmdbDetail.year || '',
    overview: item.overview || tmdbDetail.overview || '',
    poster: item.poster || tmdbDetail.poster || '',
    backdrop: item.backdrop || tmdbDetail.backdrop || '',
  };
}

function buildCombinedDetailPatch(
  item: MediaItem,
  current: MediaItem,
  jfDetail: ItemDetailResponse | null,
  tmdbDetail: TmdbDetailResponse | null,
  noAnswer: boolean,
  keepsLocal: boolean
): Partial<MediaItem> {
  const rawEpisodes = mergeEpisodesFromDetails(item, jfDetail, tmdbDetail, noAnswer);
  const episodes = keepsLocal ? keepEpisodeProgress(rawEpisodes, current.episodes) : rawEpisodes;
  return {
    // Without an answer the episodes still come, so their place stays
    isDetailLoaded: !noAnswer || current.isDetailLoaded,
    episodes,
    sizeGB: jfDetail?.sizeGB ?? item.sizeGB,
    ...buildDetailWatchPatch(current, jfDetail, keepsLocal),
    ...(tmdbDetail ? buildDetailStructurePatch(item, tmdbDetail) : {}),
    ...(tmdbDetail ? buildDetailTextPatch(item, tmdbDetail) : {}),
    ...(tmdbDetail ? buildDetailDisplayPatch(item, tmdbDetail) : {}),
  };
}

interface ItemDetailOptions {
  itemsRef: MutableRefObject<MediaItem[]>;
  watchGuardRef: MutableRefObject<WatchSaveGuard>;
  sessionSeqRef: MutableRefObject<number>;
  detailSeqRef: MutableRefObject<Map<string, number>>;
  patchItem: (item: MediaItem, patch: Partial<MediaItem>) => void;
  scheduleTimer: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
}

async function fetchItemDetails(item: MediaItem) {
  const mediaType: 'movie' | 'tv' =
    item.format === 'anime-series' || item.format === 'tv' ? 'tv' : 'movie';
  let noAnswer = false;
  const [jfDetail, tmdbDetail] = await Promise.all([
    item.jellyfinId
      ? libraryApi.getItemDetail(item.jellyfinId).catch((err: unknown) => {
          noAnswer = isNoAnswer(err);
          return null;
        })
      : null,
    item.tmdbId > 0 ? libraryApi.getTmdbDetail(mediaType, item.tmdbId).catch(() => null) : null,
  ]);
  return { jfDetail, tmdbDetail, noAnswer };
}

export function useLibraryItemDetail({
  itemsRef,
  watchGuardRef,
  sessionSeqRef,
  detailSeqRef,
  patchItem,
  scheduleTimer,
}: ItemDetailOptions) {
  const loadItemDetailRef = useRef<(item: MediaItem) => Promise<unknown>>(async () => null);
  const loadItemDetail = useCallback(
    async (item: MediaItem): Promise<Partial<MediaItem> | null> => {
      const reloadStart = watchGuardRef.current.reloadStarted();
      const sessionSeq = sessionSeqRef.current;
      const reqSeq = (detailSeqRef.current.get(item.id) ?? 0) + 1;
      detailSeqRef.current.set(item.id, reqSeq);
      try {
        const { jfDetail, tmdbDetail, noAnswer } = await fetchItemDetails(item);
        if (sessionSeqRef.current !== sessionSeq || detailSeqRef.current.get(item.id) !== reqSeq) {
          return null;
        }
        if (noAnswer) {
          scheduleTimer(() => {
            if (detailSeqRef.current.get(item.id) !== reqSeq) return;
            void loadItemDetailRef.current(itemsRef.current.find((m) => m.id === item.id) || item);
          }, LIBRARY_RETRY_MS);
        }
        if (!jfDetail && !tmdbDetail) {
          if (!noAnswer) patchItem(item, { isDetailLoaded: true });
          return null;
        }
        const current = itemsRef.current.find((m) => m.id === item.id) || item;
        const keepsLocal = watchGuardRef.current.keepsLocal(item.id, reloadStart);
        const patch = buildCombinedDetailPatch(item, current, jfDetail, tmdbDetail, noAnswer, keepsLocal);
        patchItem(item, patch);
        return patch;
      } catch {
        return null;
      }
    },
    [itemsRef, watchGuardRef, sessionSeqRef, detailSeqRef, patchItem, scheduleTimer]
  );
  loadItemDetailRef.current = loadItemDetail;
  return loadItemDetail;
}
