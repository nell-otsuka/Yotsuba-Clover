import { useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  Download,
  ExternalLink,
  HardDrive,
  MoreHorizontal,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Subtitles,
  Trash2,
  Users,
} from 'lucide-react';
import { PopoverPanel } from '../../components/ui/PopoverPanel';
import { useClickOutside } from '../../hooks/useClickOutside';
import { MediaItem } from '../../types';
import { clampDownloadPct, formatResumeCta } from '../../utils/format';
import { isTauriRuntime } from '../../utils/tauriDesktop';

interface DetailActionBarProps {
  item: MediaItem;
  isMultiSeason: boolean;
  isAdmin: boolean;
  canViewAdmin: boolean;
  syncplayEnabled: boolean;
  onWatchNow: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onPlayMpv: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onPlaySyncplay: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onQuickDownload: (item: MediaItem) => void;
  onOpenReleases: (item: MediaItem) => void;
  onSwapTorrent: (item: MediaItem) => void;
  onCancelDownload: (item: MediaItem) => void;
  onFreeSpace: (item: MediaItem) => void;
  onFetchSubtitles: (item: MediaItem) => void;
  onToggleInCatalog: (item: MediaItem) => void;
}

export function DetailActionBar({
  item,
  isMultiSeason,
  isAdmin,
  canViewAdmin,
  syncplayEnabled,
  onWatchNow,
  onPlayMpv,
  onPlaySyncplay,
  onQuickDownload,
  onOpenReleases,
  onSwapTorrent,
  onCancelDownload,
  onFreeSpace,
  onFetchSubtitles,
  onToggleInCatalog,
}: DetailActionBarProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const isDesktop = isTauriRuntime();
  const hasMoreActions = isDesktop || isAdmin;

  useClickOutside([moreRef], moreOpen, () => setMoreOpen(false));

  if (item.libraryStatus === 'ready') {
    return (
      <div className="relative z-20 flex flex-wrap items-center gap-2.5">
        <button
          onClick={() => onWatchNow(item, item.resumeEpisode, item.resumeSeason)}
          className="bg-accent text-accent-fg inline-flex h-11 items-center gap-2 rounded-xl px-6 text-sm font-semibold shadow-lg transition-colors"
        >
          <Play className="h-4 w-4 fill-current" />
          {formatResumeCta(item, isMultiSeason)}
        </button>

        {hasMoreActions && (
          <div ref={moreRef} className="relative">
            <button
              onClick={() => setMoreOpen((v) => !v)}
              aria-label="More actions"
              className="glass-pill flex h-11 w-11 items-center justify-center rounded-xl text-zinc-300 hover:text-white"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>

            <PopoverPanel
              open={moreOpen}
              className="absolute left-0 top-full z-50 mt-2 w-56 origin-top-left rounded-xl border border-white/15 bg-[#111117] p-1.5 shadow-2xl"
            >
              {isDesktop && (
                <>
                  <button
                    onClick={() => {
                      onPlayMpv(item, item.resumeEpisode, item.resumeSeason);
                      setMoreOpen(false);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/10"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-zinc-400" />
                    Open in External MPV
                  </button>
                  {syncplayEnabled && (
                    <button
                      onClick={() => {
                        onPlaySyncplay(item, item.resumeEpisode, item.resumeSeason);
                        setMoreOpen(false);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/10"
                    >
                      <Users className="h-3.5 w-3.5 text-zinc-400" />
                      Open in Syncplay.exe
                    </button>
                  )}
                </>
              )}

              {isAdmin && (
                <>
                  <button
                    onClick={() => {
                      onFetchSubtitles(item);
                      setMoreOpen(false);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/10"
                  >
                    <Subtitles className="h-3.5 w-3.5 text-zinc-400" />
                    Fetch EN Subtitles
                  </button>
                  <button
                    onClick={() => {
                      onOpenReleases(item);
                      setMoreOpen(false);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/10"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5 text-zinc-400" />
                    Replace Release
                  </button>
                  <div className="my-1 h-px bg-white/[0.08]" />
                  <button
                    onClick={() => {
                      onFreeSpace(item);
                      setMoreOpen(false);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-red-300 hover:bg-red-500/15"
                  >
                    <HardDrive className="h-3.5 w-3.5" />
                    Free All ({item.sizeGB?.toFixed(1) || '4.2'} GB)
                  </button>
                </>
              )}
            </PopoverPanel>
          </div>
        )}
      </div>
    );
  }

  if (item.libraryStatus === 'downloading') {
    return (
      <div className="glass-panel flex flex-col gap-3 rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <span className="bg-accent h-2 w-2 animate-pulse rounded-full" />
              Downloading · {clampDownloadPct(item.downloadProgress)}%
            </div>
            {canViewAdmin && (
              <div className="mt-0.5 font-mono text-[11px] text-zinc-400">
                {item.downloadRelease || 'Grabbing best 1080p release...'}
              </div>
            )}
          </div>
          <div className="flex items-center gap-3 text-xs text-zinc-300">
            <span className="font-semibold text-white">
              {(item.downloadSpeedMBs || 0).toFixed(1)} MB/s
            </span>
            <span className="text-zinc-500">·</span>
            <span>~{item.downloadEtaMin || 1}m left</span>
            {canViewAdmin && (
              <>
                <span className="text-zinc-500">·</span>
                <span>{item.downloadSeeds || 40} seeds</span>
              </>
            )}
          </div>
        </div>

        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
          <div
            className="bg-accent h-full rounded-full transition-all duration-500"
            style={{ width: `${item.downloadProgress || 0}%` }}
          />
        </div>

        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              onClick={() => onSwapTorrent(item)}
              className="bg-accent text-accent-fg inline-flex h-9 items-center gap-2 rounded-xl px-4 text-xs font-semibold"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Swap Torrent
            </button>
            <button
              onClick={() => onOpenReleases(item)}
              className="glass-pill inline-flex h-9 items-center gap-2 rounded-xl px-3.5 text-xs font-medium text-zinc-200"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Pick Release
            </button>
            <button
              onClick={() => onCancelDownload(item)}
              className="ml-auto inline-flex h-9 items-center gap-2 rounded-xl border border-red-400/25 bg-red-500/10 px-4 text-xs font-medium text-red-200 transition-colors hover:bg-red-500/25"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Cancel &amp; Wipe
            </button>
          </div>
        )}
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="inline-flex h-10 w-fit items-center rounded-xl border border-white/10 bg-white/[0.03] px-4 text-xs font-medium text-zinc-400">
        Not Installed on Server
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <button
        onClick={() => onQuickDownload(item)}
        className="bg-accent text-accent-fg inline-flex h-11 items-center gap-2 rounded-xl px-5 text-sm font-semibold shadow-lg transition-colors"
      >
        <Download className="h-4 w-4" />
        {isMultiSeason ? 'Download Season 1' : 'Download 1080p'}
      </button>

      <button
        onClick={() => onOpenReleases(item)}
        className="glass-pill inline-flex h-11 items-center gap-2 rounded-xl px-4 text-xs font-medium text-zinc-200"
      >
        <SlidersHorizontal className="h-3.5 w-3.5 text-zinc-400" />
        Pick Release
      </button>
      <button
        onClick={() => onToggleInCatalog(item)}
        className={`inline-flex h-11 items-center gap-2 rounded-xl border px-4 text-xs font-medium backdrop-blur-md transition-colors ${
          item.inWatchlist
            ? 'border-white/25 bg-white/15 text-white'
            : 'border-white/[0.09] bg-white/[0.05] text-zinc-300 hover:border-white/[0.18] hover:bg-white/10'
        }`}
      >
        {item.inWatchlist ? (
          <>
            <Check className="h-3.5 w-3.5" />
            In Library (Not Installed)
          </>
        ) : (
          <>
            <Bookmark className="h-3.5 w-3.5" />
            Add to Library
          </>
        )}
      </button>
    </div>
  );
}
