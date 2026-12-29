import type { MediaItem, ScheduleEvent } from '../types';
import { isMovieFormat, mediaTypeOf } from './format';

export type CollectionKind = MediaItem['format'];

/** See `server/services/collections.ts`. */
export interface Collection {
  id: string;
  name: string;
  icon: string;
  kinds: CollectionKind[];
  libraries: string[];
  genres: string[];
  languages: string[];
  studios: string[];
  fromYear: number | null;
  toYear: number | null;
  added: string[];
  removed: string[];
  genreSource?: 'tmdb';
  movieFolder: string;
  seriesFolder: string;
  shownTo: string[] | null;
}

export const EMPTY_COLLECTION: Omit<Collection, 'id'> = {
  name: '',
  icon: 'popcorn',
  kinds: [],
  libraries: [],
  genres: [],
  languages: [],
  studios: [],
  fromYear: null,
  toYear: null,
  added: [],
  removed: [],
  movieFolder: '',
  seriesFolder: '',
  shownTo: null,
};

export const KIND_LABELS: Record<CollectionKind, string> = {
  'anime-series': 'Anime Series',
  'anime-movie': 'Anime Movies',
  movie: 'Movies',
  tv: 'TV Shows',
};

export const DEFAULT_COLLECTIONS: Collection[] = [
  {
    ...EMPTY_COLLECTION,
    id: 'anime',
    name: 'Anime',
    icon: 'sparkles',
    kinds: ['anime-series', 'anime-movie'],
  },
  { ...EMPTY_COLLECTION, id: 'movies', name: 'Movies', icon: 'film', kinds: ['movie'] },
  { ...EMPTY_COLLECTION, id: 'tv', name: 'TV Shows', icon: 'tv', kinds: ['tv'] },
];

/** The parts of a title that decide where it belongs. */
type Sortable = Pick<MediaItem, 'id' | 'tmdbId' | 'category' | 'format' | 'genres' | 'year'> &
  Partial<Pick<MediaItem, 'entryId' | 'libraryId' | 'language' | 'studio' | 'studios' | 'tmdbGenres'>>;

function readKind({ category, format }: Pick<MediaItem, 'category' | 'format'>): CollectionKind {
  const isMovie = isMovieFormat(format);
  if (category === 'anime') return isMovie ? 'anime-movie' : 'anime-series';
  return isMovie ? 'movie' : 'tv';
}

/** The same title before and after it was installed. A card goes by its entry. */
function collectionKey({ id, tmdbId, entryId, format }: Pick<Sortable, 'id' | 'tmdbId' | 'entryId' | 'format'>) {
  if (entryId) return `al:${entryId}`;
  return tmdbId > 0 ? `${mediaTypeOf(format)}:${tmdbId}` : id;
}

/** Whether somebody put it in or took it out. What was chosen for the whole title counts for its cards. */
function readChoice(item: Sortable, { added, removed }: Collection): boolean | undefined {
  const keys = [item, { ...item, entryId: undefined }].map(collectionKey);
  const key = keys.find((own) => added.includes(own) || removed.includes(own));
  return key === undefined ? undefined : added.includes(key);
}

/** Anime can have the genres of AniList or of TMDB, whichever its collection uses. */
export function withGenresOf<T extends Pick<MediaItem, 'genres' | 'tmdbGenres'>>(
  item: T,
  collection: Pick<Collection, 'genreSource'> | undefined
): T {
  const isOther = collection?.genreSource === 'tmdb' && item.tmdbGenres;
  return isOther ? { ...item, genres: item.tmdbGenres! } : item;
}

function fitsRules(item: Sortable, collection: Collection): boolean {
  const { kinds, libraries, genres, languages, studios, fromYear, toYear } = collection;
  const lists = [kinds, libraries, genres, languages, studios];
  if (lists.every((list) => list.length === 0) && !fromYear && !toYear) return false;
  const fits = (wanted: string[], own: (string | undefined)[]) =>
    wanted.length === 0 || own.some((value) => value !== undefined && wanted.includes(value));
  const year = Number(item.year) || 0;
  return (
    fits(kinds, [readKind(item)]) &&
    fits(libraries, [item.libraryId]) &&
    fits(genres, withGenresOf(item, collection).genres) &&
    fits(languages, [item.language]) &&
    fits(studios, item.studios?.length ? item.studios : [item.studio]) &&
    (!fromYear || year >= fromYear) &&
    (!toYear || (year > 0 && year <= toYear))
  );
}

export function isInCollection(item: Sortable, collection: Collection): boolean {
  return readChoice(item, collection) ?? fitsRules(item, collection);
}

/** Puts a title in or takes it out by hand, whatever the rules say. */
export function setInCollection(item: Sortable, collection: Collection, isIn: boolean): Collection {
  const key = collectionKey(item);
  const added = collection.added.filter((k) => k !== key);
  const removed = collection.removed.filter((k) => k !== key);
  const fits = isInCollection(item, { ...collection, added, removed });
  if (isIn && !fits) added.push(key);
  if (!isIn && fits) removed.push(key);
  return { ...collection, added, removed };
}

/** Where a title is shown: in the collection that was open last, if it is in there. */
export function findCollection(
  item: Sortable | null | undefined,
  collections: Collection[],
  lastId?: string
): Collection | undefined {
  if (!item) return undefined;
  const own = collections.filter((collection) => isInCollection(item, collection));
  return own.find((collection) => collection.id === lastId) ?? own[0];
}

/** The folder for a new title, from the first of its collections that says one. */
export function findSaveFolder(item: Sortable, collections: Collection[]): string | undefined {
  const key = isMovieFormat(item.format) ? 'movieFolder' : 'seriesFolder';
  return collections.find((c) => c[key] && isInCollection(item, c))?.[key];
}

/** Sonarr and Radarr also know titles that are not in the library, without their details. */
export function isEventInCollection(
  event: ScheduleEvent,
  item: MediaItem | undefined,
  collection: Collection
): boolean {
  if (item) return isInCollection(item, collection);
  const isMovie = event.source === 'radarr';
  const format = isMovie ? 'movie' : 'tv';
  const known = { id: event.mediaId, tmdbId: 0, category: event.category, format, genres: [] };
  return isInCollection({ ...known, year: '' } as Sortable, collection);
}

/** The id for a new collection, from its name. It is part of its address. */
export function createCollectionId(name: string, taken: string[]): string {
  const base =
    name
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40)
      .replace(/-+$/, '') || 'collection';
  const reserved = ['discover', 'downloads', 'schedule', 'system', 'settings', 'title', 'watch'];
  const used = new Set([...reserved, ...taken]);
  if (!used.has(base)) return base;
  let number = 2;
  while (used.has(`${base}-${number}`)) number += 1;
  return `${base}-${number}`;
}
