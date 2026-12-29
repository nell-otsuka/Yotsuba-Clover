import { useMemo } from 'react';
import { useRelatedTitles } from '../../hooks/useLibraryExtras';
import type { MediaItem } from '../../types';
import { cardKeyOf, listRelations, titleKeyOf } from '../../utils/animeCards';
import { TitleRow } from './TitleRow';
import type { TitleRowActions } from './TitleRow';

interface MoreLikeThisProps extends TitleRowActions {
  item: MediaItem;
  /** What is in the library, which is shown as it is there. */
  allItems: MediaItem[];
}

export function MoreLikeThis({ item, ...props }: MoreLikeThisProps) {
  if (!item.entryId && !(item.tmdbId > 0)) return null;
  return <RecommendedRow key={cardKeyOf(item)} item={item} {...props} />;
}

function RecommendedRow({ item, allItems, ...actions }: MoreLikeThisProps) {
  const related = useRelatedTitles(item);
  const titles = useMemo(() => {
    const inLibrary = new Map(
      allItems.flatMap((other) => [
        [cardKeyOf(other), other] as const,
        ...(other.entryId ? [] : [[titleKeyOf(other), other] as const]),
      ])
    );
    return related
      ?.flatMap(({ key, item: found }) => inLibrary.get(key) ?? found ?? [])
      .map((title) => ({ item: title }));
  }, [related, allItems]);
  return <TitleRow heading="More Like This" titles={titles} {...actions} />;
}

/** What AniList links to an entry: seasons, movies and stories on the side. */
export function RelatedRow({ item, allItems, ...actions }: MoreLikeThisProps) {
  const titles = useMemo(() => listRelations(item, allItems), [item, allItems]);
  return <TitleRow heading="Related" titles={titles} {...actions} />;
}
