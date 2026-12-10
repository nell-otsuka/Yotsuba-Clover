import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { discoverApi, downloadsApi, LiveQueueItem, scheduleApi } from '../api/arrApi';
import { libraryApi } from '../api/libraryApi';
import { MediaItem, ReleaseCandidate, ScheduleEvent, UserAccount } from '../types';
import { canViewAdminPages } from '../utils/roles';
import { NotifyFn } from './useToasts';

interface UseLibraryOptions {
  notify: NotifyFn;
  adjustFreeSpace: (deltaGB: number) => void;
  currentUser: UserAccount | null;
  onItemMutated?: (target: { id: string; tmdbId: number }, patch: Partial<MediaItem>) => void;
}

function mergeQueueIntoItems(baseItems: MediaItem[], queue: LiveQueueItem[]): MediaItem[] {
  if (queue.length === 0) return baseItems;
  const matchedQueueIds = new Set<string>();

  const merged = baseItems.map((item) => {
    const q = queue.find(
      (qi) =>
        (item.tmdbId > 0 && qi.tmdbId === item.tmdbId) ||
        qi.title.toLowerCase() === item.title.toLowerCase()
    );
    if (!q) return item;
    matchedQueueIds.add(q.id);
    return {
      ...item,
      libraryStatus: 'downloading' as const,
      downloadProgress: q.progressPct,
      downloadSpeedMBs: q.speedMBs,
      downloadEtaMin: q.etaMin,
      downloadSeeds: q.seeds,
      downloadRelease: q.releaseTitle,
      sizeGB: q.sizeGB || item.sizeGB,
      arrQueueSource: q.source,
      arrQueueId: q.queueId,
      arrMediaId: q.arrMediaId,
      downloadId: q.downloadId,
    };
  });

  // Append active queue entries not yet in Jellyfin or catalog
  for (const q of queue) {
    if (matchedQueueIds.has(q.id)) continue;
    merged.unshift({
      id: `queue-${q.id}`,
      tmdbId: q.tmdbId,
      category: q.category,
      format:
        q.category === 'anime'
          ? q.source === 'radarr'
            ? 'anime-movie'
            : 'anime-series'
          : q.source === 'radarr'
          ? 'movie'
          : 'tv',
      title: q.title,
      year: '',
      rating: 0,
      poster: '',
      backdrop: '',
      overview: q.releaseTitle,
      genres: [q.category === 'anime' ? 'Anime' : 'Downloading'],
      runtimeMin: q.source === 'radarr' ? 110 : 24,
      releaseStatus: 'Downloading',
      studio: q.source === 'radarr' ? 'Radarr' : 'Sonarr',
      libraryStatus: 'downloading',
      inWatchlist: true,
      sizeGB: q.sizeGB,
      downloadProgress: q.progressPct,
      downloadSpeedMBs: q.speedMBs,
      downloadEtaMin: q.etaMin,
      downloadSeeds: q.seeds,
      downloadRelease: q.releaseTitle,
      arrQueueSource: q.source,
      arrQueueId: q.queueId,
      arrMediaId: q.arrMediaId,
      downloadId: q.downloadId,
      cast: [],
    });
  }

  return merged;
}

export function useLibrary({
  notify,
  adjustFreeSpace,
  currentUser,
  onItemMutated,
}: UseLibraryOptions) {
  const isAdmin = currentUser?.role === 'admin';
  const canViewAdmin = canViewAdminPages(currentUser?.role);
  const [baseItems, setBaseItems] = useState<MediaItem[]>([]);
  const [queueItems, setQueueItems] = useState<LiveQueueItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [schedule, setSchedule] = useState<ScheduleEvent[]>([]);
  const inFlightCatalogRef = useRef<Set<string>>(new Set());
  const onItemMutatedRef = useRef(onItemMutated);
  onItemMutatedRef.current = onItemMutated;

  const patchItem = useCallback((item: MediaItem, patch: Partial<MediaItem>) => {
    setBaseItems((prev) =>
      prev.map((m) =>
        m.id === item.id || (item.tmdbId > 0 && m.tmdbId === item.tmdbId && m.format === item.format)
          ? { ...m, ...patch }
          : m
      )
    );
    onItemMutatedRef.current?.({ id: item.id, tmdbId: item.tmdbId }, patch);
  }, []);

  const refreshLibrary = useCallback(async () => {
    if (!currentUser) {
      setBaseItems([]);
      setQueueItems([]);
      setSchedule([]);
      return;
    }
    setLoading(true);
    try {
      const { items: liveItems } = await libraryApi.getLibrary();
      // Preserve hydrated episodes/cast/studio/status across background refreshes
      setBaseItems((prev) => {
        if (prev.length === 0) return liveItems;
        const prevById = new Map(prev.map((m) => [m.id, m]));
        return liveItems.map((fresh) => {
          const old = prevById.get(fresh.id);
          if (!old || old.libraryStatus !== fresh.libraryStatus) return fresh;
          return {
            ...fresh,
            episodes:
              fresh.episodes && fresh.episodes.length > 0 ? fresh.episodes : old.episodes,
            seasonsCount: old.seasonsCount ?? fresh.seasonsCount,
            episodesCount: old.episodesCount ?? fresh.episodesCount,
            releaseStatus:
              old.releaseStatus && old.releaseStatus !== 'Released'
                ? old.releaseStatus
                : fresh.releaseStatus,
            studio:
              old.studio && (!fresh.studio || fresh.studio === 'Anime' || fresh.studio === 'Unknown')
                ? old.studio
                : fresh.studio,
            cast: fresh.cast.length > 0 ? fresh.cast : old.cast,
          };
        });
      });
    } catch (err) {
      notify(
        'Could not load Jellyfin library',
        err instanceof Error ? err.message : 'Check Jellyfin connection',
        'warning'
      );
    } finally {
      setLoading(false);
    }
  }, [currentUser, notify]);

  const refreshQueue = useCallback(async () => {
    if (!canViewAdmin) return;
    try {
      const { items } = await downloadsApi.getQueue();
      setQueueItems(items);
    } catch {
      // Non-fatal if qBit/Arr restarting
    }
  }, [canViewAdmin]);

  const refreshSchedule = useCallback(async () => {
    if (!currentUser) return;
    try {
      const { events } = await scheduleApi.getCalendar(21);
      setSchedule(events);
    } catch {
      // Non-fatal
    }
  }, [currentUser]);

  useEffect(() => {
    void refreshLibrary();
    void refreshSchedule();
  }, [refreshLibrary, refreshSchedule]);

  // Poll live download queue every 6 seconds for Admins and Moderators
  useEffect(() => {
    if (!canViewAdmin) return;
    void refreshQueue();
    const timer = setInterval(() => void refreshQueue(), 6000);
    return () => clearInterval(timer);
  }, [canViewAdmin, refreshQueue]);

  const items = useMemo(() => mergeQueueIntoItems(baseItems, queueItems), [baseItems, queueItems]);

  // Lazily hydrate Jellyfin episodes/size AND TMDB seasons/cast/status (including Discover & Not Installed)
  const loadItemDetail = useCallback(
    async (item: MediaItem): Promise<Partial<MediaItem> | null> => {
      const isSeries = item.format === 'anime-series' || item.format === 'tv';
      const mediaType: 'movie' | 'tv' = isSeries ? 'tv' : 'movie';

      try {
        const [jfDetail, tmdbDetail] = await Promise.all([
          item.jellyfinId ? libraryApi.getItemDetail(item.jellyfinId).catch(() => null) : null,
          item.tmdbId > 0
            ? libraryApi.getTmdbDetail(mediaType, item.tmdbId).catch(() => null)
            : null,
        ]);

        if (!jfDetail && !tmdbDetail) return null;

        let mergedEpisodes = item.episodes;
        if (jfDetail && jfDetail.episodes.length > 0) {
          if (tmdbDetail && tmdbDetail.episodes.length > 0) {
            const installedByKey = new Map(
              jfDetail.episodes.map((ep) => [`${ep.season || 1}:${ep.number}`, ep])
            );
            const merged = tmdbDetail.episodes.map(
              (tmdbEp) => installedByKey.get(`${tmdbEp.season || 1}:${tmdbEp.number}`) || tmdbEp
            );
            const seenKeys = new Set(merged.map((ep) => `${ep.season || 1}:${ep.number}`));
            for (const jfEp of jfDetail.episodes) {
              const key = `${jfEp.season || 1}:${jfEp.number}`;
              if (!seenKeys.has(key)) merged.push(jfEp);
            }
            mergedEpisodes = merged;
          } else {
            mergedEpisodes = jfDetail.episodes;
          }
        } else if (tmdbDetail && tmdbDetail.episodes.length > 0) {
          mergedEpisodes = tmdbDetail.episodes;
        }

        const seasonSet = new Set((mergedEpisodes || []).map((e) => e.season || 1));
        const seasonsCount =
          seasonSet.size > 0
            ? seasonSet.size
            : tmdbDetail?.seasonsCount ?? jfDetail?.seasonsCount ?? item.seasonsCount;

        const patch: Partial<MediaItem> = {
          episodes: mergedEpisodes,
          seasonsCount,
          episodesCount:
            mergedEpisodes && mergedEpisodes.length > 0
              ? mergedEpisodes.length
              : tmdbDetail?.episodesCount ?? jfDetail?.episodesCount ?? item.episodesCount,
          sizeGB: jfDetail?.sizeGB ?? item.sizeGB,
          releaseStatus: tmdbDetail?.releaseStatus || item.releaseStatus,
          studio:
            tmdbDetail?.studio &&
            (!item.studio || item.studio === 'Anime' || item.studio === 'Unknown')
              ? tmdbDetail.studio
              : item.studio,
          runtimeMin: item.runtimeMin || tmdbDetail?.runtimeMin || 24,
          cast: item.cast.length > 0 ? item.cast : tmdbDetail?.cast || [],
        };

        patchItem(item, patch);
        return patch;
      } catch {
        return null;
      }
    },
    [patchItem]
  );

  const activeDownloadsCount = useMemo(
    () => items.filter((i) => i.libraryStatus === 'downloading').length,
    [items]
  );

  const startReleaseDownload = (item: MediaItem, release: ReleaseCandidate) => {
    if (!isAdmin) return;
    void downloadsApi
      .grabRelease(item, release)
      .then(() => {
        patchItem(item, {
          libraryStatus: 'downloading',
          inWatchlist: true,
          downloadProgress: 1,
          downloadRelease: release.title,
          downloadSeeds: release.seeders,
        });
        notify(
          `Queued: ${item.title}`,
          `${release.indexer} · ${release.sizeGB.toFixed(1)} GB · ${release.seeders} seeds`,
          'success'
        );
        setTimeout(() => {
          void refreshQueue();
          void refreshSchedule();
        }, 2000);
      })
      .catch((err) => {
        notify('Grab Failed', err instanceof Error ? err.message : 'Check Arr connection', 'warning');
      });
  };

  const quickDownloadOrRequest = (item: MediaItem) => {
    if (!isAdmin) return;
    void discoverApi
      .request({ tmdbId: item.tmdbId, format: item.format })
      .then(() => {
        patchItem(item, {
          libraryStatus: 'downloading',
          inWatchlist: true,
          downloadProgress: 0,
          downloadRelease: 'Searching indexers via Sonarr / Radarr...',
        });
        notify(
          `Requested: ${item.title}`,
          'Sent to Seerr → Sonarr/Radarr for best TRaSH release',
          'success'
        );
        setTimeout(() => {
          void refreshQueue();
          void refreshSchedule();
        }, 2500);
      })
      .catch((err) => {
        notify(
          'Download Request Failed',
          err instanceof Error ? err.message : 'Check Seerr connection',
          'warning'
        );
      });
  };

  const downloadSeason = (item: MediaItem, seasonNum: number) => {
    if (!isAdmin) return;
    void downloadsApi
      .downloadSeason(item, seasonNum)
      .then(() => {
        notify(
          `Searching Season ${seasonNum}`,
          `${item.title} queued in Sonarr for download`,
          'success'
        );
        setTimeout(() => {
          void refreshQueue();
          void refreshSchedule();
        }, 2500);
      })
      .catch((err) => {
        notify(
          'Season Download Failed',
          err instanceof Error ? err.message : 'Check Sonarr connection',
          'warning'
        );
      });
  };

  const freeSeason = (item: MediaItem, seasonNum: number) => {
    if (!isAdmin) return;
    void downloadsApi
      .freeSpace(item, seasonNum)
      .then(() => {
        if (item.episodes) {
          patchItem(item, {
            episodes: item.episodes.map((ep) =>
              (ep.season || 1) === seasonNum ? { ...ep, downloaded: false } : ep
            ),
          });
        }
        notify(
          `Freed Season ${seasonNum}`,
          `${item.title} Season ${seasonNum} removed from disk`,
          'success'
        );
        setTimeout(() => void refreshLibrary(), 2500);
      })
      .catch((err) => {
        notify('Free Season Failed', err instanceof Error ? err.message : 'Server error', 'warning');
      });
  };

  const swapTorrent = (item: MediaItem) => {
    if (!isAdmin) return;
    void downloadsApi
      .swapTorrent(item)
      .then(() => {
        notify(
          `Swapping Torrent: ${item.title}`,
          'Blocklisted slow release & triggered fresh search',
          'success'
        );
        setTimeout(() => void refreshQueue(), 2500);
      })
      .catch((err) => {
        notify('Swap Failed', err instanceof Error ? err.message : 'Check Arr queue', 'warning');
      });
  };

  const cancelDownload = (item: MediaItem) => {
    if (!isAdmin) return;
    void downloadsApi
      .cancelAndWipe(item)
      .then(() => {
        setQueueItems((prev) =>
          prev.filter(
            (q) =>
              !(item.tmdbId > 0 && q.tmdbId === item.tmdbId) &&
              q.title.toLowerCase() !== item.title.toLowerCase()
          )
        );
        patchItem(item, {
          libraryStatus: item.inWatchlist ? 'saved' : 'discover',
          downloadProgress: undefined,
          downloadSpeedMBs: undefined,
          downloadEtaMin: undefined,
          downloadRelease: undefined,
        });
        notify(
          `Cancelled & Wiped: ${item.title}`,
          'Deleted torrent, partial files & Arr queue entry (0 MB left)',
          'warning'
        );
        setTimeout(() => {
          void refreshLibrary();
          void refreshSchedule();
        }, 2500);
      })
      .catch((err) => {
        notify('Cancel Failed', err instanceof Error ? err.message : 'Server error', 'warning');
      });
  };

  const freeSpace = (item: MediaItem) => {
    if (!isAdmin) return;
    const reclaimed = item.sizeGB || 0;
    void downloadsApi
      .freeSpace(item)
      .then(() => {
        if (reclaimed > 0) adjustFreeSpace(reclaimed);
        patchItem(item, {
          libraryStatus: 'saved',
          inWatchlist: true,
          sizeGB: 0,
          episodes: item.episodes?.map((ep) => ({ ...ep, downloaded: false })),
        });
        notify(
          reclaimed > 0 ? `Freed ${reclaimed.toFixed(1)} GB` : `Removed Files: ${item.title}`,
          `${item.title} stays in library as Not Installed (0 MB)`,
          'success'
        );
        setTimeout(() => void refreshLibrary(), 2500);
        setTimeout(() => void refreshLibrary(), 7000);
      })
      .catch((err) => {
        notify('Free Space Failed', err instanceof Error ? err.message : 'Server error', 'warning');
      });
  };

  const fetchSubtitles = (item: MediaItem) => {
    if (!isAdmin) return;
    void downloadsApi
      .fetchSubtitles(item)
      .then(() => {
        notify('Bazarr Search Started', `Searching English subtitles for ${item.title}`, 'success');
      })
      .catch((err) => {
        notify(
          'Bazarr Search Failed',
          err instanceof Error ? err.message : 'Check Bazarr status',
          'warning'
        );
      });
  };

  const toggleInCatalog = async (item: MediaItem) => {
    if (inFlightCatalogRef.current.has(item.id)) return;
    inFlightCatalogRef.current.add(item.id);
    const nextInCatalog = !item.inWatchlist;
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
        setBaseItems((prev) =>
          prev.some((m) => m.id === mergedSaved.id)
            ? prev.map((m) => (m.id === mergedSaved.id ? mergedSaved : m))
            : [...prev, mergedSaved]
        );
        onItemMutatedRef.current?.(
          { id: item.id, tmdbId: item.tmdbId },
          { inWatchlist: true, libraryStatus: 'saved' }
        );
      } else {
        await libraryApi.removeFromCatalog(item.id);
        setBaseItems((prev) =>
          prev.filter((m) => !(m.id === item.id && m.libraryStatus === 'saved'))
        );
        onItemMutatedRef.current?.(
          { id: item.id, tmdbId: item.tmdbId },
          { inWatchlist: false, libraryStatus: 'discover' }
        );
      }
      notify(
        nextInCatalog ? 'Added to Library (Not Installed)' : 'Removed from Library',
        item.title,
        'success'
      );
    } catch (err) {
      notify(
        'Catalog update failed',
        err instanceof Error ? err.message : 'Server error',
        'warning'
      );
    } finally {
      inFlightCatalogRef.current.delete(item.id);
    }
  };

  const toggleScheduleMonitor = (eventId: string) => {
    setSchedule((prev) =>
      prev.map((ev) => (ev.id === eventId ? { ...ev, monitored: !ev.monitored } : ev))
    );
  };

  return {
    items,
    loading,
    schedule,
    activeDownloadsCount,
    refreshLibrary,
    refreshQueue,
    loadItemDetail,
    startReleaseDownload,
    quickDownloadOrRequest,
    downloadSeason,
    freeSeason,
    swapTorrent,
    cancelDownload,
    freeSpace,
    fetchSubtitles,
    toggleInCatalog,
    toggleScheduleMonitor,
  };
}
