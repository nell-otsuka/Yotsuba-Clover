import { DiscoverSortMode, DiscoverStatusFilter, SortDirection } from '../api/arrApi';
import { CategoryTab, MediaItem, ScheduleEvent } from '../types';

import { isMovieFormat, localTodayIso } from './format';
import { matchesSeasonFilter, SeasonFilter } from './releaseSeasons';

export type LibraryStatusFilter = 'all' | 'ready' | 'saved';
export type LibrarySortMode = 'added' | 'rating' | 'year' | 'title' | 'size';
export type DiscoverLibraryFilter = 'all' | 'not-in-library' | 'in-library';

/** The filters every list of titles has. */
export interface MediaFilters {
  genre: string;
  season: SeasonFilter;
  release: DiscoverStatusFilter;
}

export const NO_FILTERS: MediaFilters = { genre: 'All', season: 'all', release: 'all' };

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
  const keyOf = (item: MediaItem) =>
    `${isMovieFormat(item.format) ? 'movie' : 'tv'}:${item.tmdbId}`;
  const libraryByKey = new Map(
    library.filter((item) => item.tmdbId > 0).map((item) => [keyOf(item), item])
  );
  return found.map((item) => libraryByKey.get(keyOf(item)) ?? item);
}

/** True when a title is not yet released and not already installed. */
export function isUnreleasedTitle(
  item: Pick<MediaItem, 'releaseStatus' | 'libraryStatus' | 'releaseDate'>,
  todayIso = localTodayIso()
): boolean {
  if (item.libraryStatus === 'ready') return false;
  const raw = (item.releaseStatus || '').trim();
  const date = (item.releaseDate || '').trim().slice(0, 10);
  const hasIsoDate = /^\d{4}-\d{2}-\d{2}$/.test(date);
  if (hasIsoDate) {
    if (date > todayIso) return true;
    if (raw.toLowerCase() === 'upcoming') return false;
  }
  return /upcoming|planned|production|rumored|unreleased/i.test(raw);
}

export function filterDiscoverItems(
  items: MediaItem[],
  libraryFilter: DiscoverLibraryFilter
): MediaItem[] {
  if (libraryFilter === 'not-in-library') return items.filter((item) => !isInLibrary(item));
  if (libraryFilter === 'in-library') return items.filter((item) => isInLibrary(item));
  return items;
}

export interface InLibraryDiscoverFilter extends MediaFilters {
  tab: 'all' | CategoryTab;
  sort: DiscoverSortMode;
  dir: SortDirection;
  query: string;
}

function shiftIsoDays(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function normalizeGenreToken(value: string): string {
  const lower = value.trim().toLowerCase();
  return lower === 'science fiction' ? 'sci-fi' : lower;
}

function matchesStatusFilter(
  item: MediaItem,
  status: DiscoverStatusFilter,
  todayIso: string
): boolean {
  if (status === 'all') return true;
  const raw = (item.releaseStatus || '').toLowerCase();
  const date = (item.releaseDate || '').trim().slice(0, 10);
  const hasIsoDate = /^\d{4}-\d{2}-\d{2}$/.test(date);
  const isFuture = hasIsoDate && date > todayIso;
  if (status === 'upcoming') {
    return isFuture || raw === 'upcoming' || /planned|production|rumored|unreleased/.test(raw);
  }
  if (status === 'releasing') {
    if (isFuture) return false;
    if (isMovieFormat(item.format)) {
      return hasIsoDate && date >= shiftIsoDays(todayIso, -45) && date <= todayIso;
    }
    return raw === 'releasing' || raw === 'airing' || /returning|continuing/.test(raw);
  }
  return (
    !isFuture &&
    (raw === 'finished' ||
      raw === 'completed' ||
      raw === 'released' ||
      raw === 'ended' ||
      raw === 'canceled' ||
      raw === 'cancelled')
  );
}

function matchesGenreFilter(item: MediaItem, genre: string): boolean {
  if (!genre || genre === 'All') return true;
  const normalized = normalizeGenreToken(genre);
  const itemGenres = item.genres.map(normalizeGenreToken);
  if (itemGenres.includes(normalized)) return true;
  const parts = genre.split('&').map(normalizeGenreToken);
  return itemGenres.some((g) => parts.includes(g));
}

function matchesFilters(
  item: MediaItem,
  filter: MediaFilters,
  todayIso = localTodayIso()
): boolean {
  return (
    matchesGenreFilter(item, filter.genre) &&
    matchesSeasonFilter(item, filter.season) &&
    matchesStatusFilter(item, filter.release, todayIso)
  );
}

/** Filters and sorts the user's library directly for Discover's "In library" mode. */
export function filterDiscoverInLibrary(
  items: MediaItem[],
  filter: InLibraryDiscoverFilter,
  todayIso = localTodayIso()
): MediaItem[] {
  const q = filter.query.trim().toLowerCase();
  const isSearching = q.length > 0;
  let list = items.filter((item) => isInLibrary(item));

  if (isSearching) {
    list = list.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        Boolean(item.originalTitle?.toLowerCase().includes(q))
    );
  } else {
    if (filter.tab !== 'all') {
      list = list.filter((item) => item.category === filter.tab);
    }
    list = list.filter((item) => matchesFilters(item, filter, todayIso));
  }

  const mult = filter.dir === 'asc' ? 1 : -1;
  if (filter.sort === 'rating') {
    list.sort((a, b) => (a.rating - b.rating) * mult || a.title.localeCompare(b.title));
  } else if (filter.sort === 'popular') {
    // Library items do not store a TMDB popularity score; fall back to rating then release date.
    list.sort(
      (a, b) =>
        (a.rating - b.rating) * mult ||
        compareReleaseDates(a, b, mult) ||
        a.title.localeCompare(b.title)
    );
  } else {
    list.sort((a, b) => compareReleaseDates(a, b, mult) || a.title.localeCompare(b.title));
  }

  return list;
}

export function getLibraryItems(items: MediaItem[]): MediaItem[] {
  return items.filter((i) => isInLibrary(i) || Boolean(i.downloads?.length));
}

export function extractTopGenres(items: MediaItem[]): string[] {
  const set = new Set<string>();
  items.forEach((item) => {
    item.genres.forEach((g) => set.add(g));
  });
  return ['All', ...Array.from(set).sort((a, b) => a.localeCompare(b))];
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
    list = list.filter((i) => i.libraryStatus === statusFilter);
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

export function getHeroSlides(libraryItems: MediaItem[], fallback: MediaItem[]): MediaItem[] {
  const pool = libraryItems.length > 0 ? libraryItems : fallback;
  return pool
    .filter((i) => i.backdrop)
    .sort((a, b) => {
      const rank = (i: MediaItem) =>
        i.libraryStatus === 'ready'
          ? 3
          : i.downloads?.length
            ? 2
            : i.libraryStatus === 'saved'
              ? 1
              : 0;
      const diff = rank(b) - rank(a);
      return diff !== 0 ? diff : b.rating - a.rating;
    })
    .slice(0, 6);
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
  category: CategoryTab,
  limit = 4
): ScheduleEvent[] {
  const isSoon = (event: ScheduleEvent) => Date.parse(event.airDate) - Date.now() <= SOON_MS;
  return schedule.filter((s) => s.category === category && isSoon(s)).slice(0, limit);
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
