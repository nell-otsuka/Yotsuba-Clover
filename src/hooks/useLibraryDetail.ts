import type { MutableRefObject } from 'react';
import { useCallback, useRef } from 'react';
import type { AnimeCardResponse, ItemDetailResponse, TmdbDetailResponse } from '../api/libraryApi';
import { libraryApi } from '../api/libraryApi';
import type { EpisodeItem, MediaItem } from '../types';
import { mediaTypeOf } from '../utils/format';
import { keepEpisodeProgress, NO_WATCH_FIELDS, pickWatchFields } from '../utils/watchProgress';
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

/** The first text that is not empty. */
const firstText = (...texts: (string | undefined)[]) => texts.find(Boolean) ?? '';

function buildTmdbPatch(item: MediaItem, tmdb: TmdbDetailResponse): Partial<MediaItem> {
  const knownRuntime = item.runtimeMin || 0;
  return {
    seasons: tmdb.seasons ?? item.seasons,
    seasonsCount: tmdb.seasonsCount ?? item.seasonsCount,
    joined: tmdb.seasonsCount === undefined ? item.joined : tmdb.joined,
    episodesCount: tmdb.episodesCount ?? item.episodesCount,
    // The length of the installed file is the right one
    runtimeMin: (item.jellyfinId && knownRuntime) || (tmdb.runtimeMin ?? knownRuntime),
    rating: tmdb.rating,
    ratingVotes: tmdb.ratingVotes,
    releaseDate: firstText(tmdb.releaseDate, item.releaseDate),
    releaseStatus: tmdb.releaseStatus || item.releaseStatus,
    studio: firstText(item.studio, tmdb.studio),
    studios: tmdb.studios?.length ? tmdb.studios : item.studios,
    ...(tmdb.genres.length > 0 && { genres: tmdb.genres, tmdbGenres: tmdb.tmdbGenres }),
    cast: item.cast.length > 0 ? item.cast : (tmdb.cast ?? []),
    year: firstText(item.year, tmdb.year),
    overview: firstText(item.overview, tmdb.overview),
    poster: firstText(item.poster, tmdb.poster),
    backdrop: firstText(item.backdrop, tmdb.backdrop),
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
    ...(tmdbDetail ? buildTmdbPatch(item, tmdbDetail) : {}),
  };
}

function buildCardPatch(
  item: MediaItem,
  current: MediaItem,
  card: AnimeCardResponse,
  keepsLocal: boolean
): Partial<MediaItem> {
  return {
    ...card,
    // Pictures can be chosen by hand, and the title is known once it was found
    poster: firstText(item.poster, card.poster),
    backdrop: firstText(item.backdrop, card.backdrop),
    tmdbId: card.tmdbId || item.tmdbId,
    isDetailLoaded: true,
    ...pickWatchFields(keepsLocal ? current : { ...item, ...NO_WATCH_FIELDS, ...card }),
    episodes: keepsLocal ? keepEpisodeProgress(card.episodes, current.episodes) : card.episodes,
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
  let noAnswer = false;
  if (item.entryId) {
    const card = await libraryApi.getAnimeCard(item.entryId, item.jellyfinId).catch((err: unknown) => {
      noAnswer = isNoAnswer(err);
      return null;
    });
    return { card, jfDetail: null, tmdbDetail: null, noAnswer };
  }
  const [jfDetail, tmdbDetail] = await Promise.all([
    item.jellyfinId
      ? libraryApi.getItemDetail(item.jellyfinId).catch((err: unknown) => {
          noAnswer = isNoAnswer(err);
          return null;
        })
      : null,
    // The rest of a series is only what is installed of it
    item.tmdbId > 0 && !item.isRest ? libraryApi.getTmdbDetail(mediaTypeOf(item.format), item.tmdbId).catch(() => null) : null,
  ]);
  return { card: null, jfDetail, tmdbDetail, noAnswer };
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
        const { card, jfDetail, tmdbDetail, noAnswer } = await fetchItemDetails(item);
        if (sessionSeqRef.current !== sessionSeq || detailSeqRef.current.get(item.id) !== reqSeq) {
          return null;
        }
        if (noAnswer) {
          scheduleTimer(() => {
            if (detailSeqRef.current.get(item.id) !== reqSeq) return;
            void loadItemDetailRef.current(itemsRef.current.find((m) => m.id === item.id) || item);
          }, LIBRARY_RETRY_MS);
        }
        if (!card && !jfDetail && !tmdbDetail) {
          if (!noAnswer) patchItem(item, { isDetailLoaded: true });
          return null;
        }
        const current = itemsRef.current.find((m) => m.id === item.id) || item;
        const keepsLocal = watchGuardRef.current.keepsLocal(item.id, reloadStart);
        const patch = card
          ? buildCardPatch(item, current, card, keepsLocal)
          : buildCombinedDetailPatch(item, current, jfDetail, tmdbDetail, noAnswer, keepsLocal);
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
