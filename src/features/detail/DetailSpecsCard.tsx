import { Film, Tv2 } from 'lucide-react';
import { MediaItem } from '../../types';
import { formatReadableType, isMovieFormat } from '../../utils/format';
import { SeasonGroup } from '../../utils/seasons';

interface DetailSpecsCardProps {
  item: MediaItem;
  seasonGroups: SeasonGroup[];
  canViewAdmin: boolean;
}

export function DetailSpecsCard({ item, seasonGroups, canViewAdmin }: DetailSpecsCardProps) {
  const isReady = item.libraryStatus === 'ready';
  const isMovie = isMovieFormat(item.format);

  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-hidden rounded-2xl border border-white/12 bg-zinc-900 shadow-[0_24px_60px_-15px_rgba(0,0,0,0.95)]">
        {item.poster ? (
          <img src={item.poster} alt={item.title} className="aspect-[2/3] w-full object-cover" />
        ) : (
          <div className="aspect-[2/3]" />
        )}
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
        <div className="flex items-center justify-between text-zinc-400">
          <span>Studio</span>
          <span className="max-w-[130px] truncate font-medium text-zinc-200">{item.studio}</span>
        </div>
        {canViewAdmin && (
          <div className="flex items-center justify-between text-zinc-400">
            <span>Storage</span>
            <span
              className={`font-medium ${
                isReady && item.sizeGB ? 'text-emerald-300' : 'text-zinc-300'
              }`}
            >
              {isReady && item.sizeGB ? `${item.sizeGB.toFixed(1)} GB` : '0 MB'}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
