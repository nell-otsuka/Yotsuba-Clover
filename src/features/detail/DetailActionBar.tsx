import { useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  Download,
  ExternalLink,
  HardDrive,
  MoreHorizontal,
  Play,
  SlidersHorizontal,
  Subtitles,
  Users,
} from 'lucide-react';
import { PopoverPanel } from '../../components/ui/PopoverPanel';
import { useClickOutside } from '../../hooks/useClickOutside';
import { MediaItem } from '../../types';
import { summarizeDownloads } from '../../utils/downloads';
import { formatResumeCta, isMovieFormat } from '../../utils/format';

interface DetailActionBarProps {
  item: MediaItem;
  isMultiSeason: boolean;
  isAdmin: boolean;
  syncplayEnabled: boolean;
  hasExternalPlayers: boolean;
  onWatchNow: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onPlayMpv: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onPlaySyncplay: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onQuickDownload: (item: MediaItem) => void;
  onOpenReleases: (item: MediaItem) => void;
  onDeleteTitle: (item: MediaItem) => void;
  onFetchSubtitles: (item: MediaItem) => void;
  onToggleInCatalog: (item: MediaItem) => void;
}

export function DetailActionBar({
  item,
  isMultiSeason,
  isAdmin,
  syncplayEnabled,
  hasExternalPlayers,
  onWatchNow,
  onPlayMpv,
  onPlaySyncplay,
  onQuickDownload,
  onOpenReleases,
  onDeleteTitle,
  onFetchSubtitles,
  onToggleInCatalog,
}: DetailActionBarProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);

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

        {(isAdmin || hasExternalPlayers) && (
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
              {hasExternalPlayers && (
                <>
                  <button
                    onClick={() => {
                      onPlayMpv(item, item.resumeEpisode, item.resumeSeason);
                      setMoreOpen(false);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/10"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-zinc-400" />
                    Open in MPV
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
                      Open in Syncplay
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
                      onDeleteTitle(item);
                      setMoreOpen(false);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-red-300 hover:bg-red-500/15"
                  >
                    <HardDrive className="h-3.5 w-3.5" />
                    Delete Files{item.sizeGB ? ` (${item.sizeGB.toFixed(1)} GB)` : ''}
                  </button>
                </>
              )}
            </PopoverPanel>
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

  const download = summarizeDownloads(item.downloads);
  if (isMovieFormat(item.format) && download && !download.needsAttention) return null;

  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <button
        onClick={() => onQuickDownload(item)}
        className="bg-accent text-accent-fg inline-flex h-11 items-center gap-2 rounded-xl px-5 text-sm font-semibold shadow-lg transition-colors"
      >
        <Download className="h-4 w-4" />
        Download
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
