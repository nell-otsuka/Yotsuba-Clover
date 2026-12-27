import { MediaImage } from '../../components/ui/MediaImage';
import { Description } from '../../components/ui/Description';
import { MediaMetaBar } from '../../components/ui/MediaMetaBar';
import { GenreTags } from '../../components/media/GenreTags';
import type { MediaItem } from '../../types';

interface WatchShowInfoProps {
  item: MediaItem;
  onOpenDetails: () => void;
}

/** About the show or movie as a whole. The bar beside the player only names the episode. */
export function WatchShowInfo({ item, onOpenDetails }: WatchShowInfoProps) {
  const overview = item.overview.trim();

  return (
    <div className="glass-panel relative z-10 flex flex-row items-start gap-3.5 rounded-2xl p-3.5 sm:gap-5 sm:p-5">
      <button
        type="button"
        onClick={onOpenDetails}
        aria-label={`Open ${item.title}`}
        className="w-16 shrink-0 self-start overflow-hidden rounded-xl border border-white/10 transition-colors hover:border-white/25 sm:w-24"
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

        <MediaMetaBar item={item} showRewatch />

        <GenreTags genres={item.genres} />

        {overview && <Description text={overview} className="max-sm:text-xs" />}
      </div>
    </div>
  );
}
