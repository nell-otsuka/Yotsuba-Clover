import { useCallback, useEffect, useMemo, useState } from 'react';
import { libraryApi } from '../api/libraryApi';
import { INITIAL_MEDIA, MOCK_RELEASES, MOCK_SCHEDULE } from '../data/mockData';
import { MediaItem, ReleaseCandidate, ScheduleEvent, UserAccount } from '../types';
import { NotifyFn } from './useToasts';

interface UseLibraryOptions {
  notify: NotifyFn;
  adjustFreeSpace: (deltaGB: number) => void;
  currentUser: UserAccount | null;
}

export function useLibrary({ notify, adjustFreeSpace, currentUser }: UseLibraryOptions) {
  const [items, setItems] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [schedule, setSchedule] = useState<ScheduleEvent[]>(MOCK_SCHEDULE);

  const refreshLibrary = useCallback(async () => {
    if (!currentUser) {
      setItems([]);
      return;
    }
    setLoading(true);
    try {
      const { items: liveItems } = await libraryApi.getLibrary();
      // Keep mock discover suggestions available until PR #8 wires live Seerr/TMDB Discover
      const liveKeys = new Set(
        liveItems.filter((i) => i.tmdbId > 0).map((i) => `${i.category}:${i.tmdbId}`)
      );
      const discoverPool = INITIAL_MEDIA.filter(
        (m) => !liveKeys.has(`${m.category}:${m.tmdbId}`)
      ).map((m) => ({ ...m, libraryStatus: 'discover' as const, inWatchlist: false }));

      setItems([...liveItems, ...discoverPool]);
    } catch (err) {
      notify(
        'Could not load Jellyfin library',
        err instanceof Error ? err.message : 'Check Jellyfin connection',
        'warning'
      );
      setItems(INITIAL_MEDIA);
    } finally {
      setLoading(false);
    }
  }, [currentUser, notify]);

  useEffect(() => {
    void refreshLibrary();
  }, [refreshLibrary]);

  // Lazily hydrate real Jellyfin episodes & storage size when opening an item
  const loadItemDetail = useCallback(async (item: MediaItem) => {
    if (!item.jellyfinId) return;
    try {
      const detail = await libraryApi.getItemDetail(item.jellyfinId);
      setItems((prev) =>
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
      // Keep existing metadata if detail call fails
    }
  }, []);

  const activeDownloadsCount = useMemo(
    () => items.filter((i) => i.libraryStatus === 'downloading').length,
    [items]
  );

  const startReleaseDownload = (item: MediaItem, release: ReleaseCandidate) => {
    setItems((prev) =>
      prev.map((m) =>
        m.id === item.id
          ? {
              ...m,
              libraryStatus: 'downloading',
              inWatchlist: true,
              sizeGB: release.sizeGB,
              downloadProgress: 4,
              downloadSpeedMBs: Number((19.5 + Math.random() * 11).toFixed(1)),
              downloadEtaMin: Math.max(2, Math.round((release.sizeGB * 1024) / (24 * 60))),
              downloadSeeds: release.seeders,
              downloadRelease: release.title,
            }
          : m
      )
    );
    notify(
      `Queued: ${item.title}`,
      `${release.indexer} · ${release.sizeGB.toFixed(1)} GB · ${release.seeders} seeds`,
      'success'
    );
  };

  const quickDownloadOrRequest = (item: MediaItem) => {
    if (!currentUser || currentUser.role !== 'admin') return;
    const pool = item.category === 'anime' ? MOCK_RELEASES.anime : MOCK_RELEASES.movie;
    const best = pool.find((r) => r.recommended) || pool[0];
    startReleaseDownload(item, best);
  };

  const downloadSeason = (item: MediaItem, seasonNum: number) => {
    if (!currentUser || currentUser.role !== 'admin') return;
    const estSeasonGB = item.category === 'anime' ? 9.4 : 11.8;
    setItems((prev) =>
      prev.map((m) => {
        if (m.id !== item.id) return m;
        return {
          ...m,
          libraryStatus: 'ready',
          inWatchlist: true,
          sizeGB: Number(((m.sizeGB || 0) + estSeasonGB).toFixed(1)),
          episodes: m.episodes?.map((ep) =>
            (ep.season || 1) === seasonNum
              ? {
                  ...ep,
                  downloaded: true,
                  subtitles: ep.subtitles || (m.category === 'anime' ? 'EN ASS' : 'EN SRT'),
                }
              : ep
          ),
        };
      })
    );
    adjustFreeSpace(-estSeasonGB);
    notify(
      `Season ${seasonNum} Installed`,
      `${item.title} (${estSeasonGB.toFixed(1)} GB) imported to Jellyfin`,
      'success'
    );
  };

  const freeSeason = (item: MediaItem, seasonNum: number) => {
    const estSeasonGB = item.category === 'anime' ? 9.4 : 11.8;
    setItems((prev) =>
      prev.map((m) => {
        if (m.id !== item.id) return m;
        const nextEpisodes = m.episodes?.map((ep) =>
          (ep.season || 1) === seasonNum ? { ...ep, downloaded: false } : ep
        );
        const anyLeft = Boolean(nextEpisodes?.some((ep) => ep.downloaded));
        const nextSize = anyLeft
          ? Math.max(4.2, Number(((m.sizeGB || estSeasonGB) - estSeasonGB).toFixed(1)))
          : undefined;
        return {
          ...m,
          libraryStatus: anyLeft ? 'ready' : 'saved',
          sizeGB: nextSize,
          episodes: nextEpisodes,
        };
      })
    );
    adjustFreeSpace(estSeasonGB);
    notify(
      `Freed Season ${seasonNum} (${estSeasonGB.toFixed(1)} GB)`,
      `${item.title} Season ${seasonNum} is now Not Installed (0 MB)`,
      'success'
    );
  };

  const swapTorrent = (item: MediaItem) => {
    const pool = item.category === 'anime' ? MOCK_RELEASES.anime : MOCK_RELEASES.movie;
    const alt =
      pool.find((r) => r.title !== item.downloadRelease && r.seeders >= 50) || pool[1] || pool[0];
    setItems((prev) =>
      prev.map((m) =>
        m.id === item.id
          ? {
              ...m,
              downloadRelease: alt.title,
              downloadSeeds: alt.seeders,
              downloadSpeedMBs: Number((26.4 + Math.random() * 6).toFixed(1)),
              downloadEtaMin: Math.max(1, Math.round(((100 - (m.downloadProgress || 20)) / 100) * 6)),
            }
          : m
      )
    );
    notify(
      `Swapped Torrent: ${item.title}`,
      `Blacklisted slow peer · Grabbed ${alt.indexer} (${alt.seeders} seeds)`,
      'success'
    );
  };

  const cancelDownload = (item: MediaItem) => {
    setItems((prev) =>
      prev.map((m) =>
        m.id === item.id
          ? {
              ...m,
              libraryStatus: m.inWatchlist ? 'saved' : 'discover',
              downloadProgress: undefined,
              downloadSpeedMBs: undefined,
              downloadEtaMin: undefined,
              downloadSeeds: undefined,
              downloadRelease: undefined,
            }
          : m
      )
    );
    notify(
      `Cancelled & Wiped: ${item.title}`,
      'Removed torrent, partial files & Arr queue entry (0 MB left)',
      'warning'
    );
  };

  const freeSpace = (item: MediaItem) => {
    const reclaimed = item.sizeGB || 4.2;
    setItems((prev) =>
      prev.map((m) =>
        m.id === item.id
          ? {
              ...m,
              libraryStatus: 'saved',
              inWatchlist: true,
              sizeGB: undefined,
              resumeMinutes: undefined,
              resumeEpisode: undefined,
              episodes: m.episodes?.map((ep) => ({ ...ep, downloaded: false })),
            }
          : m
      )
    );
    adjustFreeSpace(reclaimed);
    notify(
      `Freed ${reclaimed.toFixed(1)} GB`,
      `${item.title} stays in library as Not Installed (0 MB)`,
      'success'
    );
  };

  const fetchSubtitles = (item: MediaItem) => {
    setItems((prev) =>
      prev.map((m) =>
        m.id === item.id
          ? {
              ...m,
              subtitleLabel: m.category === 'anime' ? 'EN ASS (Verified)' : 'EN SRT (Bazarr)',
            }
          : m
      )
    );
    notify('Bazarr Subtitles Synced', `${item.title} · Saved .en.srt & synced`, 'success');
  };

  const toggleInCatalog = async (item: MediaItem) => {
    const nextInCatalog = !item.inWatchlist;
    try {
      if (nextInCatalog) {
        await libraryApi.addToCatalog(item);
      } else {
        await libraryApi.removeFromCatalog(item.id);
      }
      setItems((prev) =>
        prev.map((m) => {
          if (m.id !== item.id) return m;
          const nextStatus =
            m.libraryStatus === 'ready' || m.libraryStatus === 'downloading'
              ? m.libraryStatus
              : nextInCatalog
              ? 'saved'
              : 'discover';
          return { ...m, inWatchlist: nextInCatalog, libraryStatus: nextStatus };
        })
      );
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

  const boostActiveDownloadSpeeds = () => {
    setItems((prev) =>
      prev.map((m) =>
        m.libraryStatus === 'downloading'
          ? { ...m, downloadSpeedMBs: Number((27.5 + Math.random() * 5).toFixed(1)) }
          : m
      )
    );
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
    boostActiveDownloadSpeeds,
    toggleScheduleMonitor,
  };
}
