import { CategoryTab, MediaItem, ScheduleEvent } from '../types';
import { summarizeDownloads } from './downloads';

export type LibraryStatusFilter = 'all' | 'ready' | 'saved';
export type LibrarySortMode = 'recent' | 'rating' | 'year' | 'title';
export type DiscoverLibraryFilter = 'all' | 'not-in-library' | 'in-library';

export function isInLibrary(item: MediaItem): boolean {
  return item.libraryStatus === 'ready' || item.libraryStatus === 'saved' || item.inWatchlist;
}

export function filterDiscoverItems(
  items: MediaItem[],
  libraryFilter: DiscoverLibraryFilter
): MediaItem[] {
  if (libraryFilter === 'not-in-library') return items.filter((item) => !isInLibrary(item));
  if (libraryFilter === 'in-library') return items.filter((item) => isInLibrary(item));
  return items;
}

export function getLibraryItems(items: MediaItem[]): MediaItem[] {
  return items.filter((i) => isInLibrary(i) || Boolean(i.downloads));
}

export function extractTopGenres(items: MediaItem[]): string[] {
  const set = new Set<string>();
  items.forEach((item) => {
    item.genres.forEach((g) => set.add(g));
  });
  return ['All', ...Array.from(set).sort((a, b) => a.localeCompare(b))];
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
    const rank = (i: MediaItem) =>
      summarizeDownloads(i.downloads) ? 3 : i.libraryStatus === 'ready' ? 2 : 1;
    list.sort((a, b) => rank(b) - rank(a));
  }

  return list;
}

export function getHeroSlides(libraryItems: MediaItem[], fallback: MediaItem[]): MediaItem[] {
  const pool = libraryItems.length > 0 ? libraryItems : fallback;
  return pool
    .filter((i) => i.backdrop)
    .sort((a, b) => {
      const rank = (i: MediaItem) =>
        i.libraryStatus === 'ready' ? 3 : i.downloads ? 2 : i.libraryStatus === 'saved' ? 1 : 0;
      const diff = rank(b) - rank(a);
      return diff !== 0 ? diff : b.rating - a.rating;
    })
    .slice(0, 6);
}

/** Titles with a resume point, the most recently played first. */
export function getContinueWatching(libraryItems: MediaItem[], limit = 3): MediaItem[] {
  const playedAt = (item: MediaItem) => Date.parse(item.lastPlayedAt || '') || 0;
  return libraryItems
    .filter((i) => i.libraryStatus === 'ready' && Boolean(i.resumeMinutes))
    .sort((a, b) => playedAt(b) - playedAt(a))
    .slice(0, limit);
}

export function getComingSoon(
  schedule: ScheduleEvent[],
  category: CategoryTab,
  limit = 4
): ScheduleEvent[] {
  return schedule.filter((s) => s.category === category).slice(0, limit);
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
