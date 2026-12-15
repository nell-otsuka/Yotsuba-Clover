import { useEffect, useState } from 'react';
import { Film, Tv2 } from 'lucide-react';
import { MediaImage } from '../../components/ui/MediaImage';
import { MediaItem } from '../../types';
import { formatReadableType, isMovieFormat } from '../../utils/format';
import { SeasonGroup } from '../../utils/seasons';

interface DetailSpecsCardProps {
  item: MediaItem;
  seasonGroups: SeasonGroup[];
  canViewAdmin: boolean;
}

export function DetailSpecsCard({ item, seasonGroups, canViewAdmin }: DetailSpecsCardProps) {
  const [studiosOpen, setStudiosOpen] = useState(false);
  const isReady = item.libraryStatus === 'ready';
  const isMovie = isMovieFormat(item.format);

  useEffect(() => {
    setStudiosOpen(false);
  }, [item.id]);

  const studios =
    item.studios && item.studios.length > 0
      ? item.studios
      : item.studio
        ? [item.studio]
        : [];
  const primaryStudio = studios[0] || item.studio;
  const extraStudios = Math.max(0, studios.length - 1);

  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-hidden rounded-2xl border border-white/12 bg-zinc-900 shadow-[0_24px_60px_-15px_rgba(0,0,0,0.95)]">
        <MediaImage src={item.poster} className="aspect-[2/3] w-full" />
      </div>

      <div className="glass-panel flex flex-col gap-2 rounded-xl p-3 text-xs">
        <div className="flex items-center justify-between text-zinc-400">
          <span>Format</span>
          <span className="inline-flex items-center gap-1 font-medium text-zinc-200">
            {isMovie ? <Film className="h-3 w-3" /> : <Tv2 className="h-3 w-3" />}
            {formatReadableType(item.format)}
          </span>
        </div>
        {seasonGroups.length > 0 && (
          <div className="flex items-center justify-between text-zinc-400">
            <span>Seasons</span>
            <span className="font-medium text-zinc-200">
              {seasonGroups.filter((g) => g.downloadedCount > 0).length} / {seasonGroups.length}{' '}
              installed
            </span>
          </div>
        )}
        <div className="flex items-center justify-between text-zinc-400">
          <span>Status</span>
          <span className="font-medium text-zinc-200">{item.releaseStatus}</span>
        </div>
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2 text-zinc-400">
            <span className="shrink-0">Studio</span>
            {extraStudios > 0 ? (
              <span className="flex min-w-0 items-center justify-end font-medium text-zinc-200">
                <span className="truncate">{primaryStudio}</span>
                <span className="shrink-0 text-zinc-400">,</span>
                <button
                  type="button"
                  aria-expanded={studiosOpen}
                  onClick={() => setStudiosOpen((v) => !v)}
                  className="ml-1 shrink-0 text-zinc-400 transition-colors hover:text-white"
                >
                  +{extraStudios}
                </button>
              </span>
            ) : (
              <span className="max-w-[130px] truncate font-medium text-zinc-200">
                {primaryStudio}
              </span>
            )}
          </div>
          {studiosOpen && extraStudios > 0 && (
            <p className="text-[11px] leading-relaxed text-zinc-300">{studios.join(', ')}</p>
          )}
        </div>
        {canViewAdmin && isReady && item.sizeGB != null && item.sizeGB > 0 && (
          <div className="flex items-center justify-between text-zinc-400">
            <span>Storage</span>
            <span className="font-medium text-zinc-200">{item.sizeGB.toFixed(1)} GB</span>
          </div>
        )}
      </div>
    </div>
  );
}
