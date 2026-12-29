import type { MediaItem } from '../../types';
import { PosterCard } from '../ui/PosterCard';
import { PosterSkeleton } from '../ui/PosterGridSkeleton';
import { ScrollRow } from '../ui/ScrollRow';

const CARD_CLASS = 'w-[164px] shrink-0 sm:w-[168px]';

export interface TitleRowActions {
  onOpenItem: (item: MediaItem) => void;
  onWatchItem: (item: MediaItem) => void;
  /** Missing for people who can only watch. */
  onDownload?: (item: MediaItem) => void;
  onToggleInCatalog?: (item: MediaItem) => void;
}

interface TitleRowProps extends TitleRowActions {
  heading: string;
  /** Missing while they load. The note says how a title belongs to this one. */
  titles: { item: MediaItem; note?: string }[] | undefined;
}

/** Posters in one line. Nothing at all when there are none. */
export function TitleRow({
  heading,
  titles,
  onOpenItem,
  onWatchItem,
  onDownload,
  onToggleInCatalog,
}: TitleRowProps) {
  if (titles?.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-display text-base font-bold tracking-tight text-white sm:text-lg">
        {heading}
      </h2>
      <ScrollRow
        label={heading}
        className="gap-4"
        arrowOffsetClass="top-[114px] sm:top-[126px]"
      >
        {!titles &&
          Array.from({ length: 8 }, (_, i) => (
            <div key={i} className={CARD_CLASS}>
              <PosterSkeleton />
            </div>
          ))}
        {titles?.map(({ item, note }) => (
          <div key={item.id} className={CARD_CLASS}>
            <PosterCard
              item={item}
              note={note}
              marksInstalled
              onOpen={onOpenItem}
              onWatch={onWatchItem}
              onDownload={onDownload}
              onToggleInCatalog={onToggleInCatalog}
            />
          </div>
        ))}
      </ScrollRow>
    </section>
  );
}
