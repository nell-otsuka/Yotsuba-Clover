import type { CategoryTab } from '../types.js';

const COLLECTION_KINDS = ['anime-series', 'anime-movie', 'movie', 'tv'] as const;
export type CollectionKind = (typeof COLLECTION_KINDS)[number];

/**
 * A page of the app. It holds every title that fits all of its rules, plus and minus the ones
 * picked by hand. Without any rule it only holds those. The app itself sorts the titles in.
 */
export interface Collection {
  /** Part of its address, so it stays when the name changes. */
  id: string;
  name: string;
  /** Name of an icon the app knows. */
  icon: string;
  kinds: CollectionKind[];
  /** Ids of Jellyfin libraries. */
  libraries: string[];
  genres: string[];
  /** Original languages, two letters. */
  languages: string[];
  studios: string[];
  fromYear: number | null;
  toYear: number | null;
  /** Titles picked by hand, as `movie:<TMDB id>`, `tv:<TMDB id>` or their id in the app. */
  added: string[];
  removed: string[];
  /** Where the genres of anime come from. AniList when missing. */
  genreSource?: 'tmdb';
  /** Folders of Radarr and Sonarr where new titles of it are saved. Blank leaves it to them. */
  movieFolder: string;
  seriesFolder: string;
  /** Ids of the accounts that see it, or null for everyone. Nobody sees it with an empty list. */
  shownTo: string[] | null;
}

const NO_RULES = {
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

/** What everyone has until an admin changes it. */
const DEFAULTS: Record<CategoryTab, Collection> = {
  anime: {
    ...NO_RULES,
    id: 'anime',
    name: 'Anime',
    icon: 'sparkles',
    kinds: ['anime-series', 'anime-movie'],
  },
  movies: { ...NO_RULES, id: 'movies', name: 'Movies', icon: 'film', kinds: ['movie'] },
  tv: { ...NO_RULES, id: 'tv', name: 'TV Shows', icon: 'tv', kinds: ['tv'] },
};

/** The other pages of the app, whose names cannot be the id of a collection. */
const RESERVED = ['discover', 'downloads', 'schedule', 'system', 'settings', 'title', 'watch'];
const ID = /^[a-z0-9][a-z0-9-]{0,59}$/;
const MAX_COLLECTIONS = 50;

const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const isList = (value: unknown, max = 5000): value is string[] =>
  Array.isArray(value) && value.length <= max && value.every((entry) => isText(entry, 200));
const isYear = (value: unknown) =>
  value === null || (Number.isInteger(value) && Number(value) >= 1870 && Number(value) <= 2200);

const isFolder = (value: unknown) => typeof value === 'string' && value.length <= 500;

const COLLECTION_LIST_KEYS = [
  'libraries',
  'genres',
  'languages',
  'studios',
  'added',
  'removed',
] as const;

function hasValidIdentity(c: Record<keyof Collection, unknown>): boolean {
  return (
    typeof c.id === 'string' &&
    ID.test(c.id) &&
    !RESERVED.includes(c.id) &&
    isText(c.name, 40) &&
    isText(c.icon, 40)
  );
}

function hasValidRules(c: Record<keyof Collection, unknown>): boolean {
  return (
    isList(c.kinds) &&
    c.kinds.every((kind) => COLLECTION_KINDS.includes(kind as CollectionKind)) &&
    COLLECTION_LIST_KEYS.every((key) => isList(c[key])) &&
    (c.genreSource === undefined || c.genreSource === 'tmdb')
  );
}

function isCollection(value: unknown): value is Collection {
  if (typeof value !== 'object' || value === null) return false;
  const c = value as Record<keyof Collection, unknown>;
  return (
    hasValidIdentity(c) &&
    hasValidRules(c) &&
    isYear(c.fromYear) &&
    isYear(c.toYear) &&
    isFolder(c.movieFolder) &&
    isFolder(c.seriesFolder) &&
    (c.shownTo === null || isList(c.shownTo))
  );
}

/** At least one is for everyone, so that nobody ends up without a start page. */
export function areCollections(value: unknown): value is Collection[] | null {
  if (value === null) return true;
  return (
    Array.isArray(value) &&
    value.length <= MAX_COLLECTIONS &&
    value.every(isCollection) &&
    new Set(value.map((c) => c.id)).size === value.length &&
    value.some((c) => c.shownTo === null)
  );
}

/** After a page is gone. When none is left for everyone, everyone gets the usual ones back. */
export function keepPageForEveryone(left: Collection[]): Collection[] | null {
  if (left.length === 0) return null;
  if (left.some((page) => page.shownTo === null)) return left;
  const usual = Object.values(DEFAULTS).filter(({ id }) => left.every((page) => page.id !== id));
  // Without a free name for a usual page, the first one is opened for everyone
  return usual.length > 0 ? [...usual, ...left] : left.map((p, i) => (i === 0 ? { ...p, shownTo: null } : p));
}

/** The collections one person sees, in order. */
export function listCollections(
  saved: Collection[] | null,
  categories: CategoryTab[],
  userId: string
): Collection[] {
  return (saved ?? categories.map((category) => DEFAULTS[category]))
    .filter(({ shownTo }) => !shownTo || shownTo.includes(userId))
    .map((collection) => ({ ...collection, shownTo: null }));
}
