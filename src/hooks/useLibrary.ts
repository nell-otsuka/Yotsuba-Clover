import { useCallback, useEffect, useMemo, useState } from 'react';
import { discoverApi, downloadsApi, LiveQueueItem, scheduleApi } from '../api/arrApi';
import { libraryApi } from '../api/libraryApi';
import { MediaItem, ReleaseCandidate, ScheduleEvent, UserAccount } from '../types';
import { NotifyFn } from './useToasts';

interface UseLibraryOptions {
  notify: NotifyFn;
  adjustFreeSpace: (deltaGB: number) => void;
  currentUser: UserAccount | null;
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

export function useLibrary({ notify, adjustFreeSpace, currentUser }: UseLibraryOptions) {
  const isAdmin = currentUser?.role === 'admin';
  const [baseItems, setBaseItems] = useState<MediaItem[]>([]);
  const [queueItems, setQueueItems] = useState<LiveQueueItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [schedule, setSchedule] = useState<ScheduleEvent[]>([]);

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
      setBaseItems(liveItems);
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
    if (!isAdmin) return;
    try {
      const { items } = await downloadsApi.getQueue();
      setQueueItems(items);
    } catch {
      // Non-fatal if qBit/Arr restarting
    }
  }, [isAdmin]);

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

  // Poll live download queue every 6 seconds for Admins
  useEffect(() => {
    if (!isAdmin) return;
    void refreshQueue();
    const timer = setInterval(() => void refreshQueue(), 6000);
    return () => clearInterval(timer);
  }, [isAdmin, refreshQueue]);

  const items = useMemo(() => mergeQueueIntoItems(baseItems, queueItems), [baseItems, queueItems]);

  // Lazily hydrate real Jellyfin episodes & storage size when opening an item
  const loadItemDetail = useCallback(async (item: MediaItem) => {
    if (!item.jellyfinId) return;
    try {
      const detail = await libraryApi.getItemDetail(item.jellyfinId);
      setBaseItems((prev) =>
        prev.map((m) =>
          m.id === item.id
            ? {
                ...m,
                episodes: detail.episodes.length > 0 ? detail.episodes : m.episodes,
                seasonsCount: detail.seasonsCount ?? m.seasonsCount,
                episodesCount: detail.episodesCount ?? m.episodesCount,
                sizeGB: detail.sizeGB ?? m.sizeGB,
              }
            : m
        )
      );
    } catch {
      // Keep existing metadata
    }
  }, []);

  const activeDownloadsCount = useMemo(
    () => items.filter((i) => i.libraryStatus === 'downloading').length,
    [items]
  );

  const startReleaseDownload = (item: MediaItem, release: ReleaseCandidate) => {
    if (!isAdmin) return;
    void downloadsApi
      .grabRelease(item, release)
      .then(() => {
        notify(
          `Queued: ${item.title}`,
          `${release.indexer} · ${release.sizeGB.toFixed(1)} GB · ${release.seeders} seeds`,
          'success'
        );
        setTimeout(() => void refreshQueue(), 2000);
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
        notify(
          `Requested: ${item.title}`,
          'Sent to Seerr → Sonarr/Radarr for best TRaSH release',
          'success'
        );
        setTimeout(() => void refreshQueue(), 2500);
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
        setTimeout(() => void refreshQueue(), 2500);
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
        notify(
          `Freed Season ${seasonNum}`,
          `${item.title} Season ${seasonNum} removed from disk`,
          'success'
        );
        setTimeout(() => void refreshLibrary(), 2000);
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
        notify(
          `Cancelled & Wiped: ${item.title}`,
          'Deleted torrent, partial files & Arr queue entry (0 MB left)',
          'warning'
        );
        setTimeout(() => void refreshLibrary(), 2500);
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
        notify(
          reclaimed > 0 ? `Freed ${reclaimed.toFixed(1)} GB` : `Removed Files: ${item.title}`,
          `${item.title} stays in library as Not Installed (0 MB)`,
          'success'
        );
        setTimeout(() => void refreshLibrary(), 2500);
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
    const nextInCatalog = !item.inWatchlist;
    try {
      if (nextInCatalog) {
        await libraryApi.addToCatalog(item);
      } else {
        await libraryApi.removeFromCatalog(item.id);
      }
      await refreshLibrary();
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
