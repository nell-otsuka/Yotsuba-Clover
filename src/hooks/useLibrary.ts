import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { scheduleApi } from '../api/arrApi';
import { downloadsApi } from '../api/downloadsApi';
import { ApiError, NO_ANSWER } from '../api/client';
import { libraryApi, MarkChoice } from '../api/libraryApi';
import { playbackApi, ProgressReport } from '../api/playbackApi';
import {
  CategoryTab,
  DEFAULT_WATCH_THRESHOLDS,
  MediaItem,
  ScheduleEvent,
  ScheduleState,
  UserAccount,
  WatchThresholds,
} from '../types';
import { fitEvents, fitItems } from '../utils/categories';
import { nameSeason } from '../utils/downloads';
import { isMovieFormat } from '../utils/format';
import { mergeSchedule } from '../utils/schedule';
import {
  applyMark,
  applySavedWatchState,
  applyWatchProgress,
  keepEpisodeProgress,
  areAllSeen,
  NO_RESUME_POINT,
  pickWatchFields,
  WatchProgressUpdate,
} from '../utils/watchProgress';
import { WatchSaveGuard } from '../utils/watchSaveGuard';
import type { NotifyFn } from './useToasts';

interface UseLibraryOptions {
  notify: NotifyFn;
  onRefreshSystem?: () => void;
  currentUser: UserAccount | null;
  watchThresholds?: WatchThresholds;
  /** Categories that have a library. */
  categories: CategoryTab[];
  onItemMutated?: (
    target: { id: string; tmdbId: number; mediaType: 'movie' | 'tv' },
    patch: Partial<MediaItem>
  ) => void;
}

export function mergeRefreshedItem(
  old: MediaItem,
  fresh: MediaItem,
  keepLocalWatch: boolean
): MediaItem {
  return {
    ...fresh,
    isDetailLoaded: old.isDetailLoaded,
    episodes: fresh.episodes && fresh.episodes.length > 0 ? fresh.episodes : old.episodes,
    seasons: fresh.seasons ?? old.seasons,
    seasonsCount: fresh.seasonsCount ?? old.seasonsCount,
    // Both say how the seasons are shown, so they come from the same answer
    joined: fresh.seasonsCount === undefined ? old.joined : fresh.joined,
    hasSpecials: fresh.hasSpecials ?? old.hasSpecials,
    episodesCount: fresh.episodesCount ?? old.episodesCount,
    releaseDate: fresh.releaseDate || old.releaseDate,
    releaseStatus: fresh.releaseStatus || old.releaseStatus,
    studio: fresh.studio || old.studio,
    studios: fresh.studios && fresh.studios.length > 0 ? fresh.studios : old.studios,
    cast: fresh.cast.length > 0 ? fresh.cast : old.cast,
    // Progress saved after this reload started is newer than what it brought
    ...(keepLocalWatch ? pickWatchFields(old) : {}),
  };
}

const RETRY_MS = 5_000;
/** While the app stays open, others add and watch things. */
const KEEP_FRESH_MS = 10 * 60_000;
const RETURN_AFTER_MS = 60_000;

/** True when the media server gave no answer, which says nothing about what is installed. */
export function isNoAnswer(err: unknown): boolean {
  return !(err instanceof ApiError) || err.status >= 500;
}

const CUSTOM_ARTWORK_PATH = '/api/library/custom-artwork/';

export function buildDeletedTitlePatch(
  item: MediaItem,
  response: { poster?: string; backdrop?: string; artworkBytes?: number }
): Partial<MediaItem> {
  return {
    poster: response.poster || item.poster,
    backdrop: response.backdrop || item.backdrop,
    jellyfinId: undefined,
    watched: undefined,
    ...NO_RESUME_POINT,
    nextMissing: undefined,
    lastPlayedAt: undefined,
    installedEpisodes: undefined,
    libraryStatus: 'saved',
    inWatchlist: true,
    sizeGB: 0,
    artworkBytes: response.artworkBytes ?? item.artworkBytes,
    episodes: item.episodes?.map((ep) => ({ ...ep, downloaded: false })),
  };
}

export function buildRemovedCatalogPatch(item: MediaItem): {
  patch: Partial<MediaItem>;
  clearedArtwork: boolean;
} {
  const clearPoster = (item.poster || '').includes(CUSTOM_ARTWORK_PATH);
  const clearBackdrop = (item.backdrop || '').includes(CUSTOM_ARTWORK_PATH);
  return {
    patch: {
      inWatchlist: false,
      libraryStatus: 'discover',
      artworkBytes: 0,
      ...(clearPoster ? { poster: '' } : {}),
      ...(clearBackdrop ? { backdrop: '' } : {}),
    },
    clearedArtwork: clearPoster || clearBackdrop,
  };
}

export function createSessionRequestTracker() {
  let sessionSeq = 0;
  let requestSeq = 0;
  return {
    getSession() {
      return sessionSeq;
    },
    bumpSession() {
      sessionSeq += 1;
      requestSeq += 1;
    },
    start() {
      const s = sessionSeq;
      const r = ++requestSeq;
      return () => s === sessionSeq && r === requestSeq;
    },
  };
}

export function createPerTitleSeqTracker() {
  const seqByTitle = new Map<string, number>();
  return {
    start(id: string) {
      const seq = (seqByTitle.get(id) ?? 0) + 1;
      seqByTitle.set(id, seq);
      return () => seqByTitle.get(id) === seq;
    },
    clear() {
      seqByTitle.clear();
    },
  };
}

export function useLibrary({
  notify,
  onRefreshSystem,
  currentUser,
  watchThresholds = DEFAULT_WATCH_THRESHOLDS,
  categories,
  onItemMutated,
}: UseLibraryOptions) {
  const userId = currentUser?.id ?? null;
  const isAdmin = currentUser?.role === 'admin';
  const [items, setItems] = useState<MediaItem[]>([]);
  const [schedule, setSchedule] = useState<ScheduleEvent[]>([]);
  const [scheduleState, setScheduleState] = useState<ScheduleState>('loading');
  const [libraryLoaded, setLibraryLoaded] = useState(false);
  const inFlightCatalogRef = useRef<Set<string>>(new Set());
  const onItemMutatedRef = useRef(onItemMutated);
  onItemMutatedRef.current = onItemMutated;
  const onRefreshSystemRef = useRef(onRefreshSystem);
  onRefreshSystemRef.current = onRefreshSystem;
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const watchGuardRef = useRef(new WatchSaveGuard());
  const detailSeqRef = useRef<Map<string, number>>(new Map());
  const saveProgressSeqRef = useRef(createPerTitleSeqTracker());
  const libraryReqRef = useRef(createSessionRequestTracker());
  const scheduleReqRef = useRef(createSessionRequestTracker());
  const sessionSeqRef = useRef(0);
  const pendingTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  const clearPendingTimers = useCallback(() => {
    for (const timer of pendingTimersRef.current) {
      clearTimeout(timer);
    }
    pendingTimersRef.current.clear();
  }, []);

  const scheduleTimer = useCallback((fn: () => void, ms: number) => {
    const timer = setTimeout(() => {
      pendingTimersRef.current.delete(timer);
      fn();
    }, ms);
    pendingTimersRef.current.add(timer);
    return timer;
  }, []);

  useEffect(() => {
    return () => {
      clearPendingTimers();
    };
  }, [clearPendingTimers]);

  useEffect(() => {
    sessionSeqRef.current += 1;
    libraryReqRef.current.bumpSession();
    scheduleReqRef.current.bumpSession();
    detailSeqRef.current.clear();
    saveProgressSeqRef.current.clear();
    clearPendingTimers();
    libraryRetryRef.current = null;
  }, [userId, clearPendingTimers]);

  const patchItem = useCallback((item: MediaItem, patch: Partial<MediaItem>) => {
    const mediaType: 'movie' | 'tv' = isMovieFormat(item.format) ? 'movie' : 'tv';
    setItems((prev) =>
      prev.map((m) =>
        m.id === item.id ||
        (item.tmdbId > 0 &&
          m.tmdbId === item.tmdbId &&
          (isMovieFormat(m.format) ? 'movie' : 'tv') === mediaType)
          ? { ...m, ...patch }
          : m
      )
    );
    onItemMutatedRef.current?.({ id: item.id, tmdbId: item.tmdbId, mediaType }, patch);
  }, []);

  const libraryRetryRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadedAtRef = useRef(0);
  const refreshLibraryRef = useRef<() => Promise<unknown>>(async () => null);
  const refreshLibrary = useCallback(async (): Promise<MediaItem[] | null> => {
    if (!userId) {
      setItems([]);
      setSchedule([]);
      setLibraryLoaded(false);
      return null;
    }
    const isCurrent = libraryReqRef.current.start();
    const guard = watchGuardRef.current;
    const reloadStart = guard.reloadStarted();
    let willRetry = false;
    try {
      const { items: liveItems } = await libraryApi.getLibrary();
      if (!isCurrent()) {
        return null;
      }
      if (libraryRetryRef.current) clearTimeout(libraryRetryRef.current);
      libraryRetryRef.current = null;
      loadedAtRef.current = Date.now();
      // Preserve lazy-hydrated episodes/cast and guarded watch state across background refreshes
      setItems((prev) => {
        if (prev.length === 0) return liveItems;
        const prevById = new Map(prev.map((m) => [m.id, m]));
        return liveItems.map((fresh) => {
          const old = prevById.get(fresh.id);
          if (!old || old.libraryStatus !== fresh.libraryStatus) return fresh;
          return mergeRefreshedItem(old, fresh, guard.keepsLocal(fresh.id, reloadStart));
        });
      });
      return liveItems;
    } catch (err) {
      if (!isCurrent()) {
        return null;
      }
      // Says it once, then keeps trying until the server answers
      if (!libraryRetryRef.current) {
        notify(
          'Could Not Load Library',
          err instanceof Error ? err.message : NO_ANSWER,
          'warning'
        );
      }
      willRetry = isNoAnswer(err);
      if (willRetry) {
        if (libraryRetryRef.current) clearTimeout(libraryRetryRef.current);
        libraryRetryRef.current = scheduleTimer(() => void refreshLibraryRef.current(), RETRY_MS);
      }
      return null;
    } finally {
      if (!willRetry && isCurrent()) {
        setLibraryLoaded(true);
      }
    }
  }, [userId, notify, scheduleTimer]);
  refreshLibraryRef.current = refreshLibrary;

  const refreshSchedule = useCallback(async () => {
    if (!userId) {
      setSchedule([]);
      setScheduleState('loading');
      return;
    }
    setScheduleState((shown) => (shown === 'failed' ? 'loading' : shown));
    const isCurrent = scheduleReqRef.current.start();
    // What was there before still helps
    const fail = () => setScheduleState((shown) => (shown === 'ready' ? shown : 'failed'));
    try {
      const { events, isComplete } = await scheduleApi.getCalendar();
      if (!isCurrent()) {
        return;
      }
      if (isComplete) {
        setSchedule(events);
        setScheduleState('ready');
      } else {
        setSchedule((shown) => (shown.length > 0 ? shown : events));
        fail();
      }
    } catch {
      if (isCurrent()) fail();
    }
  }, [userId]);

  useEffect(() => {
    void refreshLibrary();
    void refreshSchedule();
  }, [refreshLibrary, refreshSchedule]);

  useEffect(() => {
    if (!userId) return;
    const refreshAfter = (ms: number) => {
      if (document.hidden || !loadedAtRef.current || Date.now() - loadedAtRef.current < ms) return;
      void refreshLibrary();
      void refreshSchedule();
    };
    const onVisible = () => refreshAfter(RETURN_AFTER_MS);
    const timer = setInterval(() => refreshAfter(KEEP_FRESH_MS), RETURN_AFTER_MS);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [userId, refreshLibrary, refreshSchedule]);

  // Newly imported Jellyfin titles briefly lack a poster while metadata scans finish
  const pendingPosterCount = items.filter((i) => i.libraryStatus === 'ready' && !i.poster).length;
  const pendingPosterPollsRef = useRef(0);
  useEffect(() => {
    if (pendingPosterCount === 0) {
      pendingPosterPollsRef.current = 0;
      return;
    }
    if (pendingPosterPollsRef.current >= 10) return;
    const timer = window.setTimeout(() => {
      pendingPosterPollsRef.current += 1;
      void refreshLibrary();
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [pendingPosterCount, items, refreshLibrary]);

  // Lazily hydrate Jellyfin episodes/size AND TMDB seasons/cast/status (including Discover & Not Installed)
  const loadItemDetailRef = useRef<(item: MediaItem) => Promise<unknown>>(async () => null);
  const loadItemDetail = useCallback(
    async (item: MediaItem): Promise<Partial<MediaItem> | null> => {
      const isSeries = item.format === 'anime-series' || item.format === 'tv';
      const mediaType: 'movie' | 'tv' = isSeries ? 'tv' : 'movie';
      const reloadStart = watchGuardRef.current.reloadStarted();
      const sessionSeq = sessionSeqRef.current;
      const reqSeq = (detailSeqRef.current.get(item.id) ?? 0) + 1;
      detailSeqRef.current.set(item.id, reqSeq);

      let noAnswer = false;
      try {
        const [jfDetail, tmdbDetail] = await Promise.all([
          item.jellyfinId
            ? libraryApi.getItemDetail(item.jellyfinId).catch((err: unknown) => {
                noAnswer = isNoAnswer(err);
                return null;
              })
            : null,
          item.tmdbId > 0
            ? libraryApi.getTmdbDetail(mediaType, item.tmdbId).catch(() => null)
            : null,
        ]);

        if (sessionSeqRef.current !== sessionSeq || detailSeqRef.current.get(item.id) !== reqSeq) {
          return null;
        }
        if (noAnswer) {
          scheduleTimer(() => {
            if (detailSeqRef.current.get(item.id) !== reqSeq) return;
            void loadItemDetailRef.current(itemsRef.current.find((m) => m.id === item.id) || item);
          }, RETRY_MS);
        }
        if (!jfDetail && !tmdbDetail) {
          if (!noAnswer) patchItem(item, { isDetailLoaded: true });
          return null;
        }

        let mergedEpisodes = item.episodes;
        if (jfDetail && jfDetail.episodes.length > 0) {
          if (tmdbDetail && tmdbDetail.episodes.length > 0) {
            const installedByKey = new Map(
              jfDetail.episodes.map((ep) => [`${ep.season ?? 1}:${ep.number}`, ep])
            );
            const merged = tmdbDetail.episodes.map((tmdbEp) => {
              const jfEp = installedByKey.get(`${tmdbEp.season ?? 1}:${tmdbEp.number}`);
              if (!jfEp) return tmdbEp;
              return {
                ...tmdbEp,
                ...jfEp,
                specialKind: jfEp.specialKind ?? tmdbEp.specialKind,
                displaySeason: jfEp.displaySeason ?? tmdbEp.displaySeason,
                afterEpisode: jfEp.afterEpisode ?? tmdbEp.afterEpisode,
              };
            });
            const seenKeys = new Set(merged.map((ep) => `${ep.season ?? 1}:${ep.number}`));
            for (const jfEp of jfDetail.episodes) {
              const key = `${jfEp.season ?? 1}:${jfEp.number}`;
              if (!seenKeys.has(key)) merged.push(jfEp);
            }
            mergedEpisodes = merged;
          } else {
            mergedEpisodes = jfDetail.episodes;
          }
        } else if (!noAnswer) {
          mergedEpisodes = tmdbDetail?.episodes.length
            ? tmdbDetail.episodes
            : (item.episodes ?? []);
        }

        // Progress saved after this load started is newer than what it brought
        const current = itemsRef.current.find((m) => m.id === item.id) || item;
        const keepsLocal = watchGuardRef.current.keepsLocal(item.id, reloadStart);
        if (keepsLocal) mergedEpisodes = keepEpisodeProgress(mergedEpisodes, current.episodes);

        const patch: Partial<MediaItem> = {
          // Without an answer the episodes still come, so their place stays
          isDetailLoaded: !noAnswer || current.isDetailLoaded,
          episodes: mergedEpisodes,
          seasons: tmdbDetail?.seasons ?? item.seasons,
          seasonsCount: tmdbDetail?.seasonsCount ?? item.seasonsCount,
          joined: tmdbDetail?.seasonsCount === undefined ? item.joined : tmdbDetail.joined,
          episodesCount: tmdbDetail?.episodesCount ?? item.episodesCount,
          sizeGB: jfDetail?.sizeGB ?? item.sizeGB,
          ...(keepsLocal
            ? pickWatchFields(current)
            : jfDetail
              ? {
                  watched: jfDetail.watched,
                  resumeMinutes: jfDetail.resumeMinutes,
                  resumeRuntimeMin: jfDetail.resumeRuntimeMin,
                  resumeSeason: jfDetail.resumeSeason,
                  resumeEpisode: jfDetail.resumeEpisode,
                  lastPlayedAt: jfDetail.lastPlayedAt,
                  nextMissing: jfDetail.nextMissing,
                  rewatch: jfDetail.rewatch,
                }
              : {}),
          releaseDate: tmdbDetail?.releaseDate || item.releaseDate || '',
          releaseStatus: tmdbDetail?.releaseStatus || item.releaseStatus,
          studio: tmdbDetail?.studio && !item.studio ? tmdbDetail.studio : item.studio,
          studios:
            tmdbDetail?.studios && tmdbDetail.studios.length > 0
              ? tmdbDetail.studios
              : item.studios,
          runtimeMin: item.jellyfinId
            ? item.runtimeMin || tmdbDetail?.runtimeMin || 0
            : (tmdbDetail?.runtimeMin ?? (item.runtimeMin || 0)),
          cast: item.cast.length > 0 ? item.cast : tmdbDetail?.cast || [],
          year: item.year || tmdbDetail?.year || '',
          rating: tmdbDetail ? tmdbDetail.rating : item.rating,
          ratingVotes: tmdbDetail ? tmdbDetail.ratingVotes : item.ratingVotes,
          overview: item.overview || tmdbDetail?.overview || '',
          poster: item.poster || tmdbDetail?.poster || '',
          backdrop: item.backdrop || tmdbDetail?.backdrop || '',
          ...(tmdbDetail?.genres.length
            ? { genres: tmdbDetail.genres, tmdbGenres: tmdbDetail.tmdbGenres }
            : {}),
        };

        patchItem(item, patch);
        return patch;
      } catch {
        return null;
      }
    },
    [patchItem, scheduleTimer]
  );
  loadItemDetailRef.current = loadItemDetail;

  const deleteSeason = (item: MediaItem, seasonNum: number) => {
    if (!isAdmin) return;
    const episodes = item.episodes?.map((ep) =>
      (ep.season ?? 1) === seasonNum ? { ...ep, downloaded: false } : ep
    );
    patchItem(item, {
      episodes,
      watched: episodes && areAllSeen(episodes),
      ...((item.resumeSeason ?? 1) === seasonNum ? NO_RESUME_POINT : {}),
    });
    void downloadsApi
      .deleteFiles(item, seasonNum)
      .then(() => {
        notify(`${nameSeason(item, seasonNum)} Deleted`, item.title, 'success');
        onRefreshSystemRef.current?.();
        scheduleTimer(() => void refreshLibrary(), 2500);
      })
      .catch((err) => {
        patchItem(item, item);
        void refreshLibrary();
        notify(
          'Could Not Delete Season',
          err instanceof Error ? err.message : NO_ANSWER,
          'warning'
        );
      });
  };

  const deleteTitle = (item: MediaItem) => {
    if (!isAdmin) return;
    // Deleting takes a while, so the page answers right away and goes back if it fails
    patchItem(item, buildDeletedTitlePatch(item, {}));
    void downloadsApi
      .deleteFiles(item)
      .then((response) => {
        patchItem(item, buildDeletedTitlePatch(item, response));
        notify('Files Deleted', `${item.title} stays in your library`, 'success');
        onRefreshSystemRef.current?.();
        scheduleTimer(() => {
          onRefreshSystemRef.current?.();
          void refreshLibrary();
        }, 2500);
        scheduleTimer(() => {
          onRefreshSystemRef.current?.();
          void refreshLibrary();
        }, 7000);
      })
      .catch((err) => {
        patchItem(item, item);
        void refreshLibrary();
        notify(
          'Could Not Delete Files',
          err instanceof Error ? err.message : NO_ANSWER,
          'warning'
        );
      });
  };

  const toggleInCatalog = async (item: MediaItem) => {
    if (inFlightCatalogRef.current.has(item.id)) return;
    inFlightCatalogRef.current.add(item.id);
    const nextInCatalog = !item.inWatchlist;
    const mediaType: 'movie' | 'tv' = isMovieFormat(item.format) ? 'movie' : 'tv';
    // The button answers right away, and goes back if the server says no
    const showInCatalog = (inWatchlist: boolean) => {
      setItems((prev) => prev.map((m) => (m.id === item.id ? { ...m, inWatchlist } : m)));
      onItemMutatedRef.current?.({ id: item.id, tmdbId: item.tmdbId, mediaType }, { inWatchlist });
    };
    showInCatalog(nextInCatalog);
    try {
      if (nextInCatalog) {
        const { item: saved } = await libraryApi.addToCatalog(item);
        const mergedSaved: MediaItem = {
          ...item,
          ...saved,
          inWatchlist: true,
          libraryStatus: 'saved',
          episodes: item.episodes,
          cast: item.cast.length > 0 ? item.cast : saved.cast,
        };
        setItems((prev) =>
          prev.some((m) => m.id === mergedSaved.id)
            ? prev.map((m) => (m.id === mergedSaved.id ? mergedSaved : m))
            : [...prev, mergedSaved]
        );
        onItemMutatedRef.current?.(
          { id: item.id, tmdbId: item.tmdbId, mediaType },
          { inWatchlist: true, libraryStatus: 'saved' }
        );
      } else {
        await libraryApi.removeFromCatalog(item.id);
        setItems((prev) => prev.filter((m) => !(m.id === item.id && m.libraryStatus === 'saved')));
        const { patch, clearedArtwork } = buildRemovedCatalogPatch(item);
        onItemMutatedRef.current?.({ id: item.id, tmdbId: item.tmdbId, mediaType }, patch);
        if (clearedArtwork) {
          void loadItemDetail({ ...item, ...patch });
        }
      }
      notify(nextInCatalog ? 'Added to Library' : 'Removed from Library', item.title, 'success');
    } catch (err) {
      showInCatalog(!nextInCatalog);
      notify(
        nextInCatalog ? 'Could Not Add to Library' : 'Could Not Remove from Library',
        err instanceof Error ? err.message : NO_ANSWER,
        'warning'
      );
    } finally {
      inFlightCatalogRef.current.delete(item.id);
    }
  };

  // Shows the new position right away, until Jellyfin confirms what it saved
  const recordWatchProgress = useCallback(
    (item: MediaItem, update: WatchProgressUpdate) => {
      watchGuardRef.current.changed(item.id);
      patchItem(item, { ...applyWatchProgress(item, update, watchThresholds), shelved: undefined });
    },
    [patchItem, watchThresholds]
  );

  // Saves the position in Jellyfin. A stop then shows what Jellyfin actually saved.
  const saveWatchProgress = useCallback(
    async (item: MediaItem, report: ProgressReport) => {
      if (!report.stopped) {
        await playbackApi.reportProgress(report);
        return;
      }
      const sessionSeq = sessionSeqRef.current;
      const isLatestSave = saveProgressSeqRef.current.start(item.id);
      const guard = watchGuardRef.current;
      guard.saveStarted(item.id);
      try {
        const { saved } = await playbackApi.reportProgress(report);
        if (saved && sessionSeqRef.current === sessionSeq && isLatestSave()) {
          const current = itemsRef.current.find((m) => m.id === saved.id) || item;
          patchItem(current, applySavedWatchState(current, saved));
        }
      } finally {
        guard.saveEnded(item.id);
      }
    },
    [patchItem]
  );

  /** Marks by hand what was seen. The marks show right away, and go back if the server says no. */
  const markWatched = useCallback(
    async (item: MediaItem, choice: MarkChoice): Promise<void> => {
      const sessionSeq = sessionSeqRef.current;
      const isLatestSave = saveProgressSeqRef.current.start(item.id);
      const guard = watchGuardRef.current;
      const before = itemsRef.current.find((m) => m.id === item.id) ?? item;
      guard.changed(item.id);
      guard.saveStarted(item.id);
      patchItem(before, applyMark(before, choice));
      try {
        const { saved, aniListFailed } = await libraryApi.setWatched(item.jellyfinId!, choice);
        if (sessionSeqRef.current !== sessionSeq) return;
        if (isLatestSave()) {
          const current = itemsRef.current.find((m) => m.id === saved.id) || item;
          patchItem(current, {
            ...applySavedWatchState(current, saved),
            ...(choice.watched ? { shelved: undefined } : {}),
          });
        }
        if (aniListFailed) {
          notify('Could Not Update AniList', 'It is marked as watched here', 'warning');
        }
      } catch (err) {
        if (sessionSeqRef.current !== sessionSeq) return;
        if (isLatestSave()) {
          patchItem(before, { ...pickWatchFields(before), episodes: before.episodes });
        }
        notify(
          choice.watched ? 'Could Not Mark as Watched' : 'Could Not Mark as Not Watched',
          err instanceof Error ? err.message : NO_ANSWER,
          'warning'
        );
      } finally {
        guard.saveEnded(item.id);
      }
    },
    [patchItem, notify]
  );

  const leaveContinueWatching = useCallback(
    async (item: MediaItem): Promise<void> => {
      patchItem(item, { shelved: true });
      try {
        await libraryApi.leaveContinueWatching(item.jellyfinId!);
      } catch (err) {
        patchItem(item, { shelved: undefined });
        notify(
          'Could Not Remove from Continue Watching',
          err instanceof Error ? err.message : NO_ANSWER,
          'warning'
        );
      }
    },
    [patchItem, notify]
  );

  /** Starts a rewatch, or stops it without `seasons`. Answers with the title as it is then. */
  const changeRewatch = useCallback(
    async (item: MediaItem, seasons: number[] | null): Promise<MediaItem | null> => {
      const sessionSeq = sessionSeqRef.current;
      const guard = watchGuardRef.current;
      guard.saveStarted(item.id);
      try {
        const { saved } = await (seasons
          ? libraryApi.startRewatch(item.jellyfinId!, seasons)
          : libraryApi.stopRewatch(item.jellyfinId!));
        if (sessionSeqRef.current !== sessionSeq) return null;
        const current = itemsRef.current.find((m) => m.id === saved.id) || item;
        const patch = { ...applySavedWatchState(current, saved), shelved: undefined };
        patchItem(current, patch);
        return { ...current, ...patch };
      } catch (err) {
        notify(
          seasons ? 'Could Not Start Rewatch' : 'Could Not Stop Rewatch',
          err instanceof Error ? err.message : NO_ANSWER,
          'warning'
        );
        return null;
      } finally {
        guard.saveEnded(item.id);
      }
    },
    [patchItem, notify]
  );

  const shownItems = useMemo(() => fitItems(items, categories), [items, categories]);
  const librarySchedule = useMemo(
    () => mergeSchedule(fitEvents(schedule, categories), shownItems),
    [schedule, shownItems, categories]
  );

  return {
    items: shownItems,
    libraryLoaded,
    schedule: librarySchedule,
    scheduleState,
    refreshLibrary,
    refreshSchedule,
    patchItem,
    loadItemDetail,
    recordWatchProgress,
    saveWatchProgress,
    changeRewatch,
    markWatched,
    leaveContinueWatching,
    deleteSeason,
    deleteTitle,
    toggleInCatalog,
  };
}
