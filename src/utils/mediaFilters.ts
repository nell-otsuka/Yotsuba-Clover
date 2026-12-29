import type { DiscoverSortMode, DiscoverStatusFilter, SortDirection } from '../api/arrApi';
import type { CategoryTab, MediaItem, ScheduleEvent } from '../types';

import { cardKeyOf, titleKeyOf, withStateOf } from './animeCards';
import { isMovieFormat, localTodayIso } from './format';
import { matchesFilters, NO_FILTERS, parseReleaseDateInfo } from './mediaFilterMatch';
import type { MediaFilters } from './mediaFilterMatch';
import { canWatch } from './watchAction';

export { NO_FILTERS };
export type { MediaFilters };

export type LibraryStatusFilter = 'all' | 'ready' | 'saved';
export type LibrarySortMode = 'added' | 'rating' | 'year' | 'title' | 'size';
export type DiscoverLibraryFilter = 'all' | 'not-in-library' | 'in-library';

export function defaultCollectionSortDir(sort: LibrarySortMode): SortDirection {
  return sort === 'title' ? 'asc' : 'desc';
}

export function defaultDiscoverSortDir(
  sort: DiscoverSortMode,
  status: DiscoverStatusFilter
): SortDirection {
  return sort === 'newest' && status === 'upcoming' ? 'asc' : 'desc';
}

export function isInLibrary(item: MediaItem): boolean {
  return item.libraryStatus === 'ready' || item.libraryStatus === 'saved' || item.inWatchlist;
}

/** Discover results, each replaced by the library's own entry when there is one. */
export function withLibraryTitles(found: MediaItem[], library: MediaItem[]): MediaItem[] {
  const libraryByKey = new Map<string, MediaItem>();
  for (const item of library) {
    // The first card stands for the title where nothing says which entry is meant
    const keys = [cardKeyOf(item), ...(item.tmdbId > 0 ? [titleKeyOf(item)] : [])];
    for (const key of keys) if (!libraryByKey.has(key)) libraryByKey.set(key, item);
  }
  return found.map((item) => {
    const own = libraryByKey.get(item.anilist ? (item.anilist.titleKey ?? '') : cardKeyOf(item));
    if (!own) return item;
    if (!item.anilist) return own;
    return isInLibrary(own) ? withStateOf(item, own) : item;
  });
}

/** True when a title is not yet released and not already installed. */
export function isUnreleasedTitle(
  item: Pick<MediaItem, 'releaseStatus' | 'libraryStatus' | 'releaseDate'>,
  todayIso = localTodayIso()
): boolean {
  if (item.libraryStatus === 'ready') return false;
  const { raw, hasIsoDate, isFuture } = parseReleaseDateInfo(item, todayIso);
  if (hasIsoDate) {
    if (isFuture) return true;
    if (raw === 'upcoming') return false;
  }
  return /upcoming|planned|production|rumored|unreleased/.test(raw);
}

/** Whether anything of a title is still to come that could be downloaded once it is out. */
export const hasMoreToCome = (item: Pick<MediaItem, 'format' | 'releaseStatus' | 'libraryStatus' | 'releaseDate'>) =>
  isUnreleasedTitle(item) || (!isMovieFormat(item.format) && item.releaseStatus === 'Releasing');

export function filterDiscoverItems(
  items: MediaItem[],
  libraryFilter: DiscoverLibraryFilter
): MediaItem[] {
  if (libraryFilter === 'not-in-library') return items.filter((item) => !isInLibrary(item));
  if (libraryFilter === 'in-library') return items.filter((item) => isInLibrary(item));
  return items;
}

export interface InLibraryDiscoverFilter extends MediaFilters {
  tab: CategoryTab;
  sort: DiscoverSortMode;
  dir: SortDirection;
  query: string;
}

/** Filters and sorts the user's library directly for Discover's "In library" mode. */
export function filterDiscoverInLibrary(
  items: MediaItem[],
  filter: InLibraryDiscoverFilter,
  todayIso = localTodayIso()
): MediaItem[] {
  const q = filter.query.trim().toLowerCase();
  let list = items.filter(
    (item) => isInLibrary(item) && item.category === filter.tab
  );

  if (q) {
    list = list.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        Boolean(item.originalTitle?.toLowerCase().includes(q))
    );
  }
  list = list.filter((item) => matchesFilters(item, filter, todayIso));

  const mult = filter.dir === 'asc' ? 1 : -1;
  if (filter.sort === 'rating') {
    list.sort((a, b) => (a.rating - b.rating) * mult || a.title.localeCompare(b.title));
  } else {
    list.sort((a, b) => compareReleaseDates(a, b, mult) || a.title.localeCompare(b.title));
  }

  return list;
}

export function getLibraryItems(items: MediaItem[]): MediaItem[] {
  return items.filter((i) => isInLibrary(i) || Boolean(i.downloads?.length));
}

const MAX_GENRES = 30;

export function extractTopGenres(items: MediaItem[]): string[] {
  const counts = new Map<string, number>();
  for (const genre of items.flatMap((item) => item.genres)) {
    counts.set(genre, (counts.get(genre) ?? 0) + 1);
  }
  // Anime has many tags. In a long list, those of a single title only get in the way
  const least = counts.size > MAX_GENRES ? 2 : 1;
  const genres = [...counts.keys()].filter((genre) => counts.get(genre)! >= least);
  return ['All', ...genres.sort((a, b) => a.localeCompare(b))];
}

function addedTimestamp(item: MediaItem): number {
  const parsed = Date.parse(item.addedAt || '');
  if (Number.isFinite(parsed)) return parsed;
  // Active downloads without a saved timestamp sort as most recently added
  return item.downloads && item.downloads.length > 0 ? Number.MAX_SAFE_INTEGER : 0;
}

function releaseSortKey(item: MediaItem): string {
  const raw = (item.releaseDate || '').trim().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  return item.year ? `${item.year}-01-01` : '';
}

function compareReleaseDates(a: MediaItem, b: MediaItem, mult: number): number {
  const ka = releaseSortKey(a);
  const kb = releaseSortKey(b);
  if (!ka && !kb) return 0;
  if (!ka) return 1;
  if (!kb) return -1;
  return ka.localeCompare(kb) * mult;
}

function compareAddedDates(a: MediaItem, b: MediaItem, mult: number): number {
  const ta = addedTimestamp(a);
  const tb = addedTimestamp(b);
  if (ta === 0 && tb === 0) return 0;
  if (ta === 0) return 1;
  if (tb === 0) return -1;
  return (ta - tb) * mult;
}

function itemSizeGB(item: MediaItem): number {
  return typeof item.sizeGB === 'number' && Number.isFinite(item.sizeGB) && item.sizeGB > 0
    ? item.sizeGB
    : 0;
}

export function filterAndSortLibrary(
  items: MediaItem[],
  statusFilter: LibraryStatusFilter,
  filters: MediaFilters,
  sortMode: LibrarySortMode,
  sortDir: SortDirection = defaultCollectionSortDir(sortMode)
): MediaItem[] {
  let list = items.filter((item) => matchesFilters(item, filters));

  if (statusFilter !== 'all') {
    list = list.filter((i) => (i.libraryStatus === 'ready') === (statusFilter === 'ready'));
  }

  const mult = sortDir === 'asc' ? 1 : -1;

  if (sortMode === 'rating') {
    list.sort((a, b) => (a.rating - b.rating) * mult || a.title.localeCompare(b.title));
  } else if (sortMode === 'year') {
    list.sort((a, b) => compareReleaseDates(a, b, mult) || a.title.localeCompare(b.title));
  } else if (sortMode === 'title') {
    list.sort((a, b) => a.title.localeCompare(b.title) * mult);
  } else if (sortMode === 'size') {
    list.sort((a, b) => {
      const sa = itemSizeGB(a);
      const sb = itemSizeGB(b);
      if (sa === 0 && sb === 0) return a.title.localeCompare(b.title);
      if (sa === 0) return 1;
      if (sb === 0) return -1;
      return (sa - sb) * mult || a.title.localeCompare(b.title);
    });
  } else {
    list.sort((a, b) => compareAddedDates(a, b, mult) || a.title.localeCompare(b.title));
  }

  return list;
}

const BANNER_SIZE = 6;

/** The best titles to watch right now. The rest of the library, then of the collection, fills up. */
export function getHeroSlides(items: MediaItem[]): MediaItem[] {
  const inLibrary = new Set(getLibraryItems(items));
  const rank = (item: MediaItem) =>
    canWatch(item) && !item.shelved ? 2 : inLibrary.has(item) ? 1 : 0;
  return items
    .filter((item) => item.backdrop)
    .sort((a, b) => rank(b) - rank(a) || b.rating - a.rating)
    .slice(0, BANNER_SIZE);
}

/** Titles that were started and go on, the most recently played first. */
export function getContinueWatching(libraryItems: MediaItem[], limit = 3): MediaItem[] {
  const playedAt = (item: MediaItem) => Date.parse(item.lastPlayedAt || '') || 0;
  return libraryItems
    .filter(
      (i) =>
        i.libraryStatus === 'ready' &&
        !i.shelved &&
        Boolean(i.resumeMinutes || i.resumeEpisode || i.rewatch)
    )
    .sort((a, b) => playedAt(b) - playedAt(a))
    .slice(0, limit);
}

const SOON_MS = 21 * 86_400_000;

/** The schedule also knows what is months away, which is not soon. */
export function getComingSoon(
  schedule: ScheduleEvent[],
  limit = 4
): ScheduleEvent[] {
  const isSoon = (event: ScheduleEvent) =>
    !event.isInstalled && Date.parse(event.airDate) - Date.now() <= SOON_MS;
  return schedule.filter(isSoon).slice(0, limit);
}
