import { Play, Download, Star, Tv2, Film } from 'lucide-react';
import { MediaItem } from '../../types';
import { clampDownloadPct } from '../../utils/format';

interface PosterCardProps {
  item: MediaItem;
  onOpen: (item: MediaItem) => void;
  onQuickPlay?: (item: MediaItem) => void;
  onQuickDownload?: (item: MediaItem) => void;
  downloadLabel?: string;
}

export function PosterCard({
  item,
  onOpen,
  onQuickPlay,
  onQuickDownload,
  downloadLabel = 'Download',
}: PosterCardProps) {
  const isReady = item.libraryStatus === 'ready';
  const isDownloading = item.libraryStatus === 'downloading';
  const isMovie = item.format === 'movie' || item.format === 'anime-movie';

  const formatTag = isMovie ? 'MOVIE' : item.format === 'anime-series' ? 'TV' : 'SERIES';

  return (
    <div onClick={() => onOpen(item)} className="group relative flex cursor-pointer flex-col">
      <div className="relative aspect-[2/3] w-full overflow-hidden rounded-xl border border-white/[0.08] bg-zinc-900/90 transition-all duration-300 group-hover:border-white/25 group-hover:shadow-[0_14px_38px_-12px_rgba(0,0,0,0.85)]">
        <img
          src={item.poster}
          alt={item.title}
          loading="lazy"
          className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.04]"
        />

        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/85 via-black/30 to-transparent" />

        {isDownloading && (
          <div className="absolute left-2 top-2">
            <span className="flex items-center gap-1 rounded-md border border-white/20 bg-black/80 px-1.5 py-0.5 text-[10px] font-semibold text-white backdrop-blur-md">
              <span className="bg-accent h-1.5 w-1.5 animate-pulse rounded-full" />
              {clampDownloadPct(item.downloadProgress)}%
            </span>
          </div>
        )}

        {/* Center Hover Action */}
        <div className="absolute inset-0 flex items-center justify-center bg-black/35 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
          {isReady && onQuickPlay ? (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onQuickPlay(item);
              }}
              title="Watch Now"
              className="bg-accent text-accent-fg flex h-12 w-12 items-center justify-center rounded-full shadow-xl transition-transform duration-200 hover:scale-110"
            >
              <Play className="ml-0.5 h-5 w-5 fill-current" />
            </button>
          ) : !isDownloading && onQuickDownload ? (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onQuickDownload(item);
              }}
              title={downloadLabel}
              className="bg-accent text-accent-fg flex h-10 items-center gap-1.5 rounded-full px-4 text-xs font-semibold shadow-xl transition-transform duration-200 hover:scale-105"
            >
              <Download className="h-3.5 w-3.5" />
              {downloadLabel}
            </button>
          ) : null}
        </div>

        {/* Live Download Strip */}
        {isDownloading && (
          <div className="absolute inset-x-0 bottom-0 h-1 bg-white/15">
            <div
              className="bg-accent h-full transition-all duration-500"
              style={{ width: `${item.downloadProgress || 0}%` }}
            />
          </div>
        )}

        {/* Resume Strip */}
        {isReady && item.resumeMinutes && (
          <div className="absolute inset-x-0 bottom-0 h-1 bg-white/15">
            <div
              className="bg-accent h-full"
              style={{
                width: `${Math.min(
                  95,
                  Math.round((item.resumeMinutes / Math.max(1, item.runtimeMin)) * 100)
                )}%`,
              }}
            />
          </div>
        )}
      </div>

      {/* Metadata footer */}
      <div className="mt-2.5 flex flex-col gap-1 px-0.5">
        <h3 className="truncate text-[13px] font-medium text-zinc-100 transition-colors group-hover:text-white">
          {item.title}
        </h3>
        <div className="flex items-center gap-1.5 text-[11px] text-zinc-500">
          <span className="inline-flex items-center gap-0.5 rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-medium text-zinc-300">
            {isMovie ? <Film className="h-2.5 w-2.5" /> : <Tv2 className="h-2.5 w-2.5" />}
            {formatTag}
          </span>
          <span>{item.year}</span>
          {item.episodesCount && (
            <>
              <span>·</span>
              <span>{item.episodesCount} ep</span>
            </>
          )}
          <span className="ml-auto inline-flex items-center gap-0.5 text-zinc-300">
            <Star className="h-2.5 w-2.5 fill-zinc-300 text-zinc-300" />
            {item.rating.toFixed(1)}
          </span>
        </div>
      </div>
    </div>
  );
}
