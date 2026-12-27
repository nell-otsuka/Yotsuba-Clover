import type { AniListHistory } from './anilistHistory.js';
import type { AniListStatus } from './anilistProgress.js';
import { listAnimeGenres } from './animeDiscover.js';
import type { AnimeDiscover } from './animeDiscover.js';
import type { JellyfinClient } from './jellyfinClient.js';
import { readLibraries } from './mediaLibraries.js';
import type { LibraryUse } from './mediaLibraries.js';
import type {
  DiscoverMediaDto,
  DiscoverSortMode,
  DiscoverStatusFilter,
  DiscoverTab,
  SeerrClient,
  SortDirection,
} from './seerrClient.js';
import { catalogMediaType, tmdbMediaKey } from '../store/catalogStore.js';
import type { CatalogStore } from '../store/catalogStore.js';

export interface DiscoverQueryDeps {
  seerr: SeerrClient;
  anime?: AnimeDiscover;
  history?: Pick<AniListHistory, 'listIds'>;
  jellyfin?: JellyfinClient;
  catalog?: CatalogStore;
  getLibraryUses?: () => Record<string, LibraryUse>;
}

export interface ParsedDiscoverQuery {
  tab: DiscoverTab;
  q: string;
  genre: string;
  sort: DiscoverSortMode;
  dir: SortDirection | undefined;
  status: DiscoverStatusFilter;
  season: string;
  onlyNotInLibrary: boolean;
  list: AniListStatus | undefined;
  page: number;
}

interface DiscoverSession {
  userId: string;
  jellyfinToken: string;
}

const LIST_STATUSES = new Set<unknown>([
  'CURRENT',
  'PLANNING',
  'COMPLETED',
  'PAUSED',
  'DROPPED',
  'REPEATING',
]);
const DISCOVER_TABS = new Set<DiscoverTab>(['all', 'anime', 'movies', 'tv']);
const DISCOVER_SORTS = new Set<DiscoverSortMode>(['newest', 'popular', 'rating']);
const DISCOVER_STATUSES = new Set<DiscoverStatusFilter>(['all', 'upcoming', 'releasing', 'finished']);
const INSTALLED_KEYS_TTL_MS = 15_000;

function pickEnum<T extends string>(raw: unknown, allowed: Set<T>, fallback: T): T {
  const value = String(raw ?? '');
  return allowed.has(value as T) ? (value as T) : fallback;
}

function readOptionalDir(raw: unknown): SortDirection | undefined {
  const value = String(raw ?? '');
  return value === 'asc' || value === 'desc' ? value : undefined;
}

export function parseDiscoverQuery(raw: Record<string, unknown>): ParsedDiscoverQuery {
  return {
    tab: pickEnum(raw.tab || 'all', DISCOVER_TABS, 'all'),
    q: String(raw.q || '').trim(),
    genre: String(raw.genre || '').trim(),
    sort: pickEnum(raw.sort || 'newest', DISCOVER_SORTS, 'newest'),
    dir: readOptionalDir(raw.dir),
    status: pickEnum(raw.status || 'all', DISCOVER_STATUSES, 'all'),
    season: String(raw.season || ''),
    onlyNotInLibrary: String(raw.library || 'all') === 'not-in-library',
    list: LIST_STATUSES.has(raw.list) ? (raw.list as AniListStatus) : undefined,
    page: Math.max(1, Number(raw.page) || 1),
  };
}

export class LibraryKeyCache {
  private readonly cache = new Map<string, { at: number; keys: Set<string> }>();

  constructor(
    private readonly jellyfin?: JellyfinClient,
    private readonly catalog?: CatalogStore,
    private readonly getLibraryUses?: () => Record<string, LibraryUse>
  ) {}

  async load(session?: DiscoverSession): Promise<Set<string>> {
    const keys = this.readCatalogKeys();
    if (!this.jellyfin || !session) return keys;

    const cached = this.cache.get(session.userId);
    if (cached && Date.now() - cached.at < INSTALLED_KEYS_TTL_MS) {
      for (const key of cached.keys) keys.add(key);
      return keys;
    }

    const fresh = await this.fetchJellyfinKeys(this.jellyfin, session);
    if (fresh) {
      this.cache.set(session.userId, { at: Date.now(), keys: fresh });
      for (const key of fresh) keys.add(key);
    }
    return keys;
  }

  private readCatalogKeys(): Set<string> {
    const keys = new Set<string>();
    if (!this.catalog) return keys;
    for (const entry of this.catalog.list()) {
      if (entry.tmdbId > 0) {
        keys.add(tmdbMediaKey(catalogMediaType(entry.format), entry.tmdbId));
      }
    }
    return keys;
  }

  private async fetchJellyfinKeys(
    jellyfin: JellyfinClient,
    session: DiscoverSession
  ): Promise<Set<string> | null> {
    try {
      const views = await jellyfin.getUserViews(session.userId, session.jellyfinToken);
      const mediaViews = readLibraries(views, this.getLibraryUses?.());
      const fresh = new Set<string>();
      await Promise.all(
        mediaViews.map(async (view) => {
          const items = await jellyfin.getLibraryItems(
            session.userId,
            session.jellyfinToken,
            view.id,
            'ProviderIds'
          );
          for (const item of items) {
            const tmdbId = Number(item.ProviderIds?.Tmdb || 0);
            if (tmdbId > 0) {
              fresh.add(tmdbMediaKey(item.Type === 'Movie' ? 'movie' : 'tv', tmdbId));
            }
          }
        })
      );
      return fresh;
    } catch {
      // Best effort: catalog keys still apply if Jellyfin is temporarily unreachable
      return null;
    }
  }
}

function buildExcludeFilter(libraryKeys: Set<string>): ((item: DiscoverMediaDto) => boolean) | undefined {
  if (libraryKeys.size === 0) return undefined;
  return (item) => {
    const mediaType =
      item.format === 'movie' || item.format === 'anime-movie' ? 'movie' : 'tv';
    return libraryKeys.has(tmdbMediaKey(mediaType, item.tmdbId));
  };
}

function shouldUseAniList(query: ParsedDiscoverQuery, hasIds: boolean): boolean {
  if (query.tab !== 'anime') return false;
  if (hasIds) return true;
  if (query.genre && query.genre !== 'All') return true;
  return Boolean(query.q && (query.season || query.status !== 'all'));
}

export async function executeDiscoverQuery(
  deps: Pick<DiscoverQueryDeps, 'seerr' | 'anime' | 'history'>,
  keyCache: LibraryKeyCache,
  query: ParsedDiscoverQuery,
  session: DiscoverSession
) {
  const exclude = query.onlyNotInLibrary
    ? buildExcludeFilter(await keyCache.load(session))
    : undefined;
  // A search stays in the open tab
  const isHidden =
    query.tab === 'all'
      ? exclude
      : (item: DiscoverMediaDto) => item.category !== query.tab || Boolean(exclude?.(item));
  const ids =
    query.list && query.tab === 'anime'
      ? await deps.history?.listIds(session.userId, query.list)
      : undefined;
  const options = {
    genre: query.genre,
    sort: query.sort,
    dir: query.dir,
    status: query.status,
    season: query.season,
    exclude,
    ids,
  };
  let result;
  if (shouldUseAniList(query, Boolean(ids)) && deps.anime) {
    result = await deps.anime.list(query.page, query.q ? { ...options, query: query.q } : options);
  } else if (query.q) {
    result = await deps.seerr.search(query.q, query.page, isHidden, {
      tab: query.tab,
      genre: query.genre,
      status: query.status,
      season: query.season,
    });
  } else {
    result = await deps.seerr.discover(query.tab, query.page, options);
  }
  return query.tab === 'anime' ? { ...result, genres: listAnimeGenres(query.genre) } : result;
}
