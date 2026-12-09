import { MediaItem } from '../types';

export type LibraryStatusFilter = 'all' | 'ready' | 'saved';
export type LibrarySortMode = 'recent' | 'rating' | 'year' | 'title';

export function getLibraryItems(items: MediaItem[]): MediaItem[] {
  return items.filter(
    (i) =>
      i.libraryStatus === 'ready' ||
      i.libraryStatus === 'downloading' ||
      i.libraryStatus === 'saved' ||
      i.inWatchlist
  );
}

export function extractTopGenres(items: MediaItem[]): string[] {
  const counts = new Map<string, number>();
  items.forEach((item) => {
    item.genres.forEach((g) => counts.set(g, (counts.get(g) || 0) + 1));
  });
  return [
    'All',
    ...Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([g]) => g),
  ];
}

export function filterAndSortLibrary(
  items: MediaItem[],
  statusFilter: LibraryStatusFilter,
  selectedGenre: string,
  sortMode: LibrarySortMode
): MediaItem[] {
  let list = [...items];

  if (statusFilter !== 'all') {
    list = list.filter((i) => i.libraryStatus === statusFilter);
  }

  if (selectedGenre !== 'All') {
    list = list.filter((i) => i.genres.includes(selectedGenre));
  }

  if (sortMode === 'rating') {
    list.sort((a, b) => b.rating - a.rating);
  } else if (sortMode === 'year') {
    list.sort((a, b) => Number(b.year) - Number(a.year));
  } else if (sortMode === 'title') {
    list.sort((a, b) => a.title.localeCompare(b.title));
  } else {
    const rank = (s: MediaItem['libraryStatus']) =>
      s === 'downloading' ? 3 : s === 'ready' ? 2 : 1;
    list.sort((a, b) => rank(b.libraryStatus) - rank(a.libraryStatus));
  }

  return list;
}

export function getHeroSlides(libraryItems: MediaItem[], fallback: MediaItem[]): MediaItem[] {
  const pool = libraryItems.length > 0 ? libraryItems : fallback;
  return [...pool]
    .sort((a, b) => {
      const rank = (s: MediaItem['libraryStatus']) =>
        s === 'ready' ? 3 : s === 'downloading' ? 2 : s === 'saved' ? 1 : 0;
      const diff = rank(b.libraryStatus) - rank(a.libraryStatus);
      return diff !== 0 ? diff : b.rating - a.rating;
    })
    .slice(0, 6);
}

export function getRelatedMedia(item: MediaItem, allItems: MediaItem[], limit = 6): MediaItem[] {
  return allItems
    .filter((other) => other.id !== item.id)
    .map((other) => {
      const sameCat = other.category === item.category ? 3 : 0;
      const sharedGenres = other.genres.filter((g) => item.genres.includes(g)).length;
      return { other, score: sameCat + sharedGenres };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((r) => r.other);
}
