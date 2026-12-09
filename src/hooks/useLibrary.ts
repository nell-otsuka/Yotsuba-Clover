import { useEffect, useMemo, useState } from 'react';
import { INITIAL_MEDIA, MOCK_RELEASES, MOCK_SCHEDULE } from '../data/mockData';
import { MediaItem, ReleaseCandidate, ScheduleEvent, UserAccount } from '../types';
import { NotifyFn } from './useToasts';

interface UseLibraryOptions {
  notify: NotifyFn;
  adjustFreeSpace: (deltaGB: number) => void;
  currentUser: UserAccount | null;
}

export function useLibrary({ notify, adjustFreeSpace, currentUser }: UseLibraryOptions) {
  const [items, setItems] = useState<MediaItem[]>(INITIAL_MEDIA);
  const [schedule, setSchedule] = useState<ScheduleEvent[]>(MOCK_SCHEDULE);

  // Simulated download progress ticker (replaced by WebSocket qBit/Arr stream in Phase 2)
  useEffect(() => {
    const timer = setInterval(() => {
      const completed: { title: string; sizeGB: number }[] = [];

      setItems((prev) =>
        prev.map((item) => {
          if (item.libraryStatus !== 'downloading') return item;
          const speed = Math.max(
            14.2,
            Math.min(34.5, (item.downloadSpeedMBs || 22.4) + (Math.random() * 3.4 - 1.5))
          );
          const nextPct = Math.min(100, (item.downloadProgress || 0) + 1.8);
          if (nextPct >= 100) {
            const finalSize = item.sizeGB || (item.category === 'anime' ? 12.4 : 6.8);
            completed.push({ title: item.title, sizeGB: finalSize });
            return {
              ...item,
              libraryStatus: 'ready',
              inWatchlist: true,
              sizeGB: finalSize,
              downloadProgress: undefined,
              downloadSpeedMBs: undefined,
              downloadEtaMin: undefined,
              downloadSeeds: undefined,
              downloadRelease: undefined,
              episodes: item.episodes?.map((ep) => ({
                ...ep,
                downloaded: true,
                subtitles: ep.subtitles || item.subtitleLabel || 'EN ASS',
              })),
            };
          }
          const remainingRatio = (100 - nextPct) / 100;
          const estSizeMB = (item.sizeGB || 10) * 1024;
          const etaMin = Math.max(1, Math.round((estSizeMB * remainingRatio) / (speed * 60)));
          return {
            ...item,
            downloadProgress: nextPct,
            downloadSpeedMBs: Number(speed.toFixed(1)),
            downloadEtaMin: etaMin,
          };
        })
      );

      completed.forEach((c) => {
        adjustFreeSpace(-c.sizeGB);
        notify(`${c.title} Installed`, 'Imported to Jellyfin · Ready to watch', 'success');
      });
    }, 2200);

    return () => clearInterval(timer);
  }, [notify, adjustFreeSpace]);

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
    if (currentUser && currentUser.role !== 'admin' && !currentUser.autoApproveRequests) {
      notify(
        `Requested: ${item.title}`,
        'Sent to Admin for download approval',
        'success'
      );
      return;
    }
    const pool = item.category === 'anime' ? MOCK_RELEASES.anime : MOCK_RELEASES.movie;
    const best = pool.find((r) => r.recommended) || pool[0];
    startReleaseDownload(item, best);
  };

  const downloadSeason = (item: MediaItem, seasonNum: number) => {
    if (currentUser && currentUser.role !== 'admin' && !currentUser.autoApproveRequests) {
      notify(
        `Requested Season ${seasonNum}`,
        `${item.title} · Sent to Admin for approval`,
        'success'
      );
      return;
    }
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

  const toggleInCatalog = (item: MediaItem) => {
    const nextInCatalog = !item.inWatchlist;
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
      item.title
    );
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
    schedule,
    activeDownloadsCount,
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
