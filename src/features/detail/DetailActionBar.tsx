import { useRef, useState } from 'react';
import {
  Bookmark,
  Download,
  ExternalLink,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  MoreHorizontal,
  Play,
  Subtitles,
} from 'lucide-react';
import { PopoverPanel } from '../../components/ui/PopoverPanel';
import { useClickOutside } from '../../hooks/useClickOutside';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { MediaItem } from '../../types';
import { isRunning, summarizeDownloads } from '../../utils/downloads';
import { formatResumeCta, isMovieFormat } from '../../utils/format';
import { isUnreleasedTitle } from '../../utils/mediaFilters';

interface DetailActionBarProps {
  item: MediaItem;
  isMultiSeason: boolean;
  hasPlayableMedia: boolean;
  isAdmin: boolean;
  hasExternalPlayers: boolean;
  onWatchNow: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onPlayMpv: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onOpenReleases: (item: MediaItem) => void;
  onOpenArtwork?: (item: MediaItem) => void;
  onDeleteTitle: (item: MediaItem) => void;
  onFetchSubtitles: (item: MediaItem) => void;
  onToggleInCatalog: (item: MediaItem) => void;
}

export function DetailActionBar({
  item,
  isMultiSeason,
  hasPlayableMedia,
  isAdmin,
  hasExternalPlayers,
  onWatchNow,
  onPlayMpv,
  onOpenReleases,
  onOpenArtwork,
  onDeleteTitle,
  onFetchSubtitles,
  onToggleInCatalog,
}: DetailActionBarProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);

  useClickOutside([moreRef], moreOpen, () => setMoreOpen(false));
  useEscapeKey(moreOpen, () => setMoreOpen(false));

  const isFinalizing = Boolean(item.downloads?.some((d) => d.step === 'importing'));
  const isReplacing = Boolean(item.downloads?.some((d) => d.replacing && isRunning(d)));

  if (item.libraryStatus === 'ready') {
    return (
      <div className="relative z-20 flex flex-wrap items-center gap-2.5">
        {hasPlayableMedia ? (
          <button
            onClick={() => onWatchNow(item, item.resumeEpisode, item.resumeSeason)}
            className="bg-accent text-accent-fg inline-flex h-11 items-center gap-2 rounded-xl px-6 text-sm font-semibold shadow-lg transition-colors"
          >
            <Play className="h-4 w-4 fill-current" />
            {formatResumeCta(item, isMultiSeason)}
          </button>
        ) : (
          <div className="inline-flex h-11 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.05] px-5 text-sm font-medium text-zinc-200">
            <Loader2 className="h-4 w-4 animate-spin text-zinc-400" />
            {isReplacing
              ? 'Replacing release...'
              : isFinalizing
                ? 'Adding to library...'
                : 'Loading episodes...'}
          </div>
        )}

        {isAdmin && (
          <button
            onClick={() => onOpenReleases(item)}
            className="glass-pill inline-flex h-11 items-center gap-2 rounded-xl px-4 text-xs font-medium text-zinc-200 transition-colors hover:text-white"
          >
            {isReplacing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-400" />
            ) : (
              <Download className="h-3.5 w-3.5 text-zinc-400" />
            )}
            {isReplacing ? 'Replacing...' : 'Pick Release'}
          </button>
        )}

        {(isAdmin || hasExternalPlayers) && (
          <div ref={moreRef} className="relative">
            <button
              onClick={() => setMoreOpen((v) => !v)}
              aria-label="More actions"
              aria-haspopup="menu"
              aria-expanded={moreOpen}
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
                </>
              )}

              {isAdmin && (
                <>
                  {onOpenArtwork && item.jellyfinId && (
                    <button
                      onClick={() => {
                        onOpenArtwork(item);
                        setMoreOpen(false);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/10"
                    >
                      <ImageIcon className="h-3.5 w-3.5 text-zinc-400" />
                      Change Artwork
                    </button>
                  )}
                  <button
                    onClick={() => {
                      onFetchSubtitles(item);
                      setMoreOpen(false);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/10"
                  >
                    <Subtitles className="h-3.5 w-3.5 text-zinc-400" />
                    Manage Subtitles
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
        Not Installed
      </div>
    );
  }

  const download = summarizeDownloads(item.downloads);
  if (isMovieFormat(item.format) && download && !download.needsAttention) return null;

  const isUnreleased = isUnreleasedTitle(item);

  return (
    <div className="relative z-20 flex flex-wrap items-center gap-2.5">
      {!isUnreleased && (
        <button
          onClick={() => onOpenReleases(item)}
          className="bg-accent text-accent-fg inline-flex h-11 items-center gap-2 rounded-xl px-5 text-sm font-semibold shadow-lg transition-colors"
        >
          <Download className="h-4 w-4" />
          Pick Release
        </button>
      )}
      <button
        onClick={() => onToggleInCatalog(item)}
        className={
          isUnreleased
            ? item.inWatchlist
              ? 'inline-flex h-11 items-center gap-2 rounded-xl border border-white/25 bg-white/15 px-5 text-sm font-semibold text-white shadow-lg backdrop-blur-md transition-colors hover:bg-white/20'
              : 'bg-accent text-accent-fg inline-flex h-11 items-center gap-2 rounded-xl px-5 text-sm font-semibold shadow-lg transition-colors'
            : `inline-flex h-11 items-center gap-2 rounded-xl border px-4 text-xs font-medium backdrop-blur-md transition-colors ${
                item.inWatchlist
                  ? 'border-white/25 bg-white/15 text-white'
                  : 'border-white/[0.09] bg-white/[0.05] text-zinc-300 hover:border-white/[0.18] hover:bg-white/10'
              }`
        }
      >
        <Bookmark
          className={`${isUnreleased ? 'h-4 w-4' : 'h-3.5 w-3.5'} ${item.inWatchlist ? 'fill-current' : ''}`}
        />
        {item.inWatchlist ? 'In Library' : 'Add to Library'}
      </button>
      {onOpenArtwork && item.inWatchlist && item.tmdbId > 0 && (
        <div ref={moreRef} className="relative">
          <button
            onClick={() => setMoreOpen((v) => !v)}
            aria-label="More actions"
            aria-haspopup="menu"
            aria-expanded={moreOpen}
            className="glass-pill flex h-11 w-11 items-center justify-center rounded-xl text-zinc-300 hover:text-white"
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>

          <PopoverPanel
            open={moreOpen}
            className="absolute left-0 top-full z-50 mt-2 w-56 origin-top-left rounded-xl border border-white/15 bg-[#111117] p-1.5 shadow-2xl"
          >
            <button
              onClick={() => {
                onOpenArtwork(item);
                setMoreOpen(false);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/10"
            >
              <ImageIcon className="h-3.5 w-3.5 text-zinc-400" />
              Change Artwork
            </button>
          </PopoverPanel>
        </div>
      )}
    </div>
  );
}
