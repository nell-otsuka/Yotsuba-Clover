import { useMemo } from 'react';
import type { CategoryTab, MediaItem } from '../types';
import { cardKeyOf, titleKeyOf } from '../utils/animeCards';
import { CATEGORY_LABELS } from '../utils/categories';
import { isMovieFormat } from '../utils/format';
import { filterAndSortLibrary, NO_FILTERS, withLibraryTitles } from '../utils/mediaFilters';
import { useDiscoverSearch, useSearchTerm } from './useDiscoverSearch';
import type { DiscoverSearch } from './useDiscoverSearch';

const MAX_IN_LIBRARY = 10;
/** Also how many rows stand there while a group loads, so what follows stays in place. */
export const MAX_FOUND = 5;
const RECENT_COUNT = 8;

export interface PaletteGroup {
  id: 'library' | CategoryTab;
  label: string;
  items: MediaItem[];
  /** Below the titles, when there are more. */
  note?: string;
  loading?: boolean;
  failed?: boolean;
}

function findInLibrary(items: MediaItem[], query: string): MediaItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return filterAndSortLibrary(items, 'all', NO_FILTERS, 'added').slice(0, RECENT_COUNT);
  return items.filter(({ title, originalTitle, studio, studios, genres, year }) =>
    [title, originalTitle ?? '', studio, ...(studios ?? []), ...genres, year].some((text) =>
      text.toLowerCase().includes(q)
    )
  );
}

function listLibrary(found: MediaItem[], query: string): PaletteGroup {
  const items = found.slice(0, MAX_IN_LIBRARY);
  const more = found.length - items.length;
  return {
    id: 'library',
    label: query.trim() ? 'Library' : 'Recently Added',
    items,
    note: more > 0 ? `${more} more, type more to narrow down` : undefined,
  };
}

/** What the search at the top shows: the library first, then each part of Discover. */
export function usePaletteGroups(
  query: string,
  items: MediaItem[],
  { canViewAdmin, categories }: { canViewAdmin: boolean; categories: CategoryTab[] }
) {
  const search = useSearchTerm(query);
  const anime = useDiscoverSearch(search, 'anime', categories.includes('anime'));
  const titles = useDiscoverSearch(search, 'titles', categories.some((id) => id !== 'anime'));

  const inLibrary = useMemo(
    () =>
      findInLibrary(
        canViewAdmin ? items : items.filter((item) => item.libraryStatus !== 'discover'),
        query
      ),
    [items, canViewAdmin, query]
  );

  const known = new Set(inLibrary.flatMap((item) => [cardKeyOf(item), titleKeyOf(item)]));
  // The seasons of a series are entries of their own, also when the series is listed above
  const isNew = (item: MediaItem) =>
    item.anilist
      ? item.anilist.isShared || !known.has(item.anilist.titleKey ?? '')
      : !known.has(cardKeyOf(item));

  const toGroup = (id: CategoryTab): PaletteGroup => {
    const { items: found, loading, failed }: DiscoverSearch = id === 'anime' ? anime : titles;
    const own = found.filter(
      (item) => isNew(item) && (id === 'anime' || isMovieFormat(item.format) === (id === 'movies'))
    );
    return {
      id,
      label: CATEGORY_LABELS[id],
      items: withLibraryTitles(own.slice(0, MAX_FOUND), items),
      note: own.length > MAX_FOUND ? 'There are more, type more to narrow down' : undefined,
      loading,
      failed,
    };
  };

  return {
    groups: [listLibrary(inLibrary, query), ...categories.map(toGroup)],
    searchNow: search.searchNow,
  };
}
