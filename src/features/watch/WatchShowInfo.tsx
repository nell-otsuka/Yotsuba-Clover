import { MediaImage } from '../../components/ui/MediaImage';
import { MediaMetaBar } from '../../components/ui/MediaMetaBar';
import { MediaItem } from '../../types';

interface WatchShowInfoProps {
  item: MediaItem;
  onOpenDetails: () => void;
}

/** About the show or movie as a whole. The episode is named in the bar above the player. */
export function WatchShowInfo({ item, onOpenDetails }: WatchShowInfoProps) {
  const overview = item.overview.trim();

  return (
    <div className="glass-panel relative z-10 flex flex-col gap-4 rounded-2xl p-4 sm:flex-row sm:items-start sm:gap-5 sm:p-5">
      <button
        type="button"
        onClick={onOpenDetails}
        aria-label={`Open ${item.title}`}
        className="w-20 shrink-0 self-start overflow-hidden rounded-xl border border-white/10 transition-opacity hover:opacity-90 sm:w-24"
      >
        <MediaImage src={item.poster} className="aspect-[2/3] w-full" />
      </button>

      <div className="flex min-w-0 flex-1 flex-col gap-2.5">
        <button
          type="button"
          onClick={onOpenDetails}
          className="max-w-full self-start text-left font-display text-base font-bold text-white transition-colors hover:underline sm:text-lg"
        >
          {item.title}
        </button>

        <MediaMetaBar
          year={item.year}
          releaseDate={item.releaseDate}
          rating={item.rating}
          runtimeMin={item.runtimeMin || 0}
        />

        {item.genres.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {item.genres.map((g) => (
              <span
                key={g}
                className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-[11px] font-medium text-zinc-300"
              >
                {g}
              </span>
            ))}
          </div>
        )}

        {overview && (
          <p className="max-w-3xl text-xs leading-relaxed text-zinc-300 sm:text-sm">{overview}</p>
        )}
      </div>
    </div>
  );
}
