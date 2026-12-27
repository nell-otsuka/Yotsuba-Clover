import { useEffect, useMemo, useState } from 'react';
import { libraryApi } from '../../api/libraryApi';
import type { MediaItem, RelatedTitle } from '../../types';
import { collectionKey } from '../../utils/collections';
import { isMovieFormat } from '../../utils/format';
import { PosterCard } from '../ui/PosterCard';
import { PosterSkeleton } from '../ui/PosterGridSkeleton';
import { ScrollRow } from '../ui/ScrollRow';

const CARD_CLASS = 'w-[164px] shrink-0 sm:w-[168px]';

/** Shown at once when a title is opened again. */
const known = new Map<string, RelatedTitle[]>();

interface MoreLikeThisProps {
  item: MediaItem;
  /** What is in the library, which is shown as it is there. */
  allItems: MediaItem[];
  onOpenItem: (item: MediaItem) => void;
  onWatchItem: (item: MediaItem) => void;
  /** Missing for people who can only watch. */
  onDownload?: (item: MediaItem) => void;
  onToggleInCatalog?: (item: MediaItem) => void;
}

export function MoreLikeThis({ item, ...props }: MoreLikeThisProps) {
  const { tmdbId } = item;
  if (!(tmdbId > 0)) return null;
  const mediaType = isMovieFormat(item.format) ? 'movie' : 'tv';
  return (
    <RelatedRow key={`${mediaType}:${tmdbId}`} mediaType={mediaType} tmdbId={tmdbId} {...props} />
  );
}

function RelatedRow({
  mediaType,
  tmdbId,
  allItems,
  onOpenItem,
  onWatchItem,
  onDownload,
  onToggleInCatalog,
}: Omit<MoreLikeThisProps, 'item'> & { mediaType: 'movie' | 'tv'; tmdbId: number }) {
  const id = `${mediaType}:${tmdbId}`;
  const [related, setRelated] = useState(known.get(id));

  useEffect(() => {
    let isCurrent = true;
    void libraryApi
      .getRelated(mediaType, tmdbId)
      .then((res) => {
        known.set(id, res.titles);
        return res.titles;
      })
      .catch(() => known.get(id) ?? [])
      .then((titles) => isCurrent && setRelated(titles));
    return () => {
      isCurrent = false;
    };
  }, [id, mediaType, tmdbId]);

  const titles = useMemo(() => {
    const inLibrary = new Map(allItems.map((other) => [collectionKey(other), other]));
    return related?.flatMap(({ key, item }) => inLibrary.get(key) ?? item ?? []);
  }, [related, allItems]);

  if (titles?.length === 0) return null;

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
        {!titles &&
          Array.from({ length: 8 }, (_, i) => (
            <div key={i} className={CARD_CLASS}>
              <PosterSkeleton />
            </div>
          ))}
        {titles?.map((title) => (
          <div key={title.id} className={CARD_CLASS}>
            <PosterCard
              item={title}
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
