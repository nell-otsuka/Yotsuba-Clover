import { useEffect, useState } from 'react';
import { Film, Tv2 } from 'lucide-react';
import { MediaImage } from '../../components/ui/MediaImage';
import { MediaItem } from '../../types';
import { formatReadableType, isMovieFormat } from '../../utils/format';
import { SeasonGroup } from '../../utils/seasons';
import { formatStorageBytes, totalItemBytes } from '../../utils/storage';

interface DetailSpecsCardProps {
  item: MediaItem;
  seasonGroups: SeasonGroup[];
  canViewAdmin: boolean;
}

export function DetailSpecsCard({ item, seasonGroups, canViewAdmin }: DetailSpecsCardProps) {
  const [studiosOpen, setStudiosOpen] = useState(false);
  const isMovie = isMovieFormat(item.format);
  const storageBytes = totalItemBytes(item);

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
  const remainingStudios = studios.slice(1);
  const extraStudios = remainingStudios.length;

  return (
    <div className="contents md:flex md:flex-col md:gap-3">
      <div className="self-start overflow-hidden rounded-xl border border-white/12 md:self-auto md:rounded-2xl bg-zinc-900 shadow-[0_24px_60px_-15px_rgba(0,0,0,0.95)]">
        <MediaImage src={item.poster} className="aspect-[2/3] w-full" />
      </div>

      <div className="glass-panel order-last col-span-2 grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-2 rounded-xl p-3 text-xs">
        <span className="text-zinc-400">Format</span>
        <span className="inline-flex items-center justify-end gap-1 font-medium text-zinc-200">
          {isMovie ? <Film className="h-3 w-3 shrink-0" /> : <Tv2 className="h-3 w-3 shrink-0" />}
          {formatReadableType(item.format)}
        </span>
        {seasonGroups.length > 0 && (
          <>
            <span className="text-zinc-400">Seasons</span>
            <span className="text-right font-medium text-zinc-200">
              {seasonGroups.filter((g) => g.downloadedCount > 0).length} / {seasonGroups.length}{' '}
              installed
            </span>
          </>
        )}
        <span className="text-zinc-400">Status</span>
        <span className="text-right font-medium text-zinc-200">{item.releaseStatus}</span>
        {primaryStudio && (
          <>
            <span className="text-zinc-400">Studio</span>
            {extraStudios > 0 ? (
              <div className="flex min-w-0 flex-col items-end gap-1 text-right font-medium text-zinc-200">
                <span className="flex max-w-full items-center justify-end">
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
                {studiosOpen && (
                  <span className="text-zinc-300">{remainingStudios.join(', ')}</span>
                )}
              </div>
            ) : (
              <span className="truncate text-right font-medium text-zinc-200">{primaryStudio}</span>
            )}
          </>
        )}
        {canViewAdmin && storageBytes > 0 && (
          <>
            <span className="text-zinc-400">Storage</span>
            <span className="text-right font-medium text-zinc-200">
              {formatStorageBytes(storageBytes)}
            </span>
          </>
        )}
      </div>
    </div>
  );
}
