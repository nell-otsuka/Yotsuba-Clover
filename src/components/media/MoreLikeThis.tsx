import { useMemo } from 'react';
import { MediaItem } from '../../types';
import { getRelatedMedia } from '../../utils/mediaFilters';
import { PosterCard } from '../ui/PosterCard';
import { ScrollRow } from '../ui/ScrollRow';

interface MoreLikeThisProps {
  item: MediaItem;
  allItems: MediaItem[];
  onOpenItem: (item: MediaItem) => void;
  onWatchItem: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  /** Missing for people who can only watch. */
  onDownload?: (item: MediaItem) => void;
}

export function MoreLikeThis({
  item,
  allItems,
  onOpenItem,
  onWatchItem,
  onDownload,
}: MoreLikeThisProps) {
  const related = useMemo(() => getRelatedMedia(item, allItems, 12), [item, allItems]);
  if (related.length === 0) return null;

  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-display text-base font-bold tracking-tight text-white sm:text-lg">
        More Like This
      </h2>
      <ScrollRow
        label="More like this"
        className="gap-4"
        arrowOffsetClass="top-[114px] sm:top-[126px]"
      >
        {related.map((rel) => (
          <div key={rel.id} className="w-[164px] shrink-0 sm:w-[168px]">
            <PosterCard
              item={rel}
              onOpen={onOpenItem}
              onQuickPlay={(it) => onWatchItem(it, it.resumeEpisode, it.resumeSeason)}
              onDownload={onDownload}
            />
          </div>
        ))}
      </ScrollRow>
    </section>
  );
}
