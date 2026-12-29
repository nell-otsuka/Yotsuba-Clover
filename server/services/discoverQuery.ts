import type { AniListHistory } from './anilistHistory.js';
import type { AniListStatus } from './anilistProgress.js';
import type { AnimeLibrary } from './animeLibrary.js';
import type { AnimeDiscover } from './animeDiscover.js';
import type { JellyfinClient } from './jellyfinClient.js';
import type { AnimeIds } from './animeIds.js';
import { listCategories, readLibraries } from './mediaLibraries.js';
import type { LibraryUse } from './mediaLibraries.js';
import type {
  DiscoverMediaDto,
  DiscoverPageDto,
  DiscoverSortMode,
  DiscoverStatusFilter,
  DiscoverTab,
  SeerrClient,
  SortDirection,
} from './seerrClient.js';
import { catalogMediaType, tmdbMediaKey } from '../store/catalogStore.js';
import type { CatalogStore } from '../store/catalogStore.js';
import { KeptAnswers } from '../utils/keptAnswers.js';

export interface DiscoverQueryDeps {
  seerr: SeerrClient;
  anime: AnimeDiscover;
  animeIds: Pick<AnimeIds, 'load' | 'has'>;
  history?: Pick<AniListHistory, 'listIds'>;
  library?: Pick<AnimeLibrary, 'usesAniList' | 'listShown'>;
  jellyfin?: JellyfinClient;
  catalog?: CatalogStore;
  getLibraryUses?: () => Record<string, LibraryUse>;
}

export interface ParsedDiscoverQuery {
  tab: DiscoverTab;
  q: string;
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
const DISCOVER_TABS = new Set<DiscoverTab>(['anime', 'movies', 'tv', 'titles']);
const DISCOVER_SORTS = new Set<DiscoverSortMode>(['newest', 'popular', 'rating']);
const DISCOVER_STATUSES = new Set<DiscoverStatusFilter>(['all', 'upcoming', 'releasing', 'finished']);
const INSTALLED_KEYS_TTL_MS = 15_000;
const CATEGORIES_TTL_MS = 60_000;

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
    tab: pickEnum(raw.tab, DISCOVER_TABS, 'movies'),
    q: String(raw.q || '').trim(),
    sort: pickEnum(raw.sort, DISCOVER_SORTS, 'popular'),
    dir: readOptionalDir(raw.dir),
    status: pickEnum(raw.status, DISCOVER_STATUSES, 'all'),
    season: String(raw.season || ''),
    onlyNotInLibrary: String(raw.library || 'all') === 'not-in-library',
    list: LIST_STATUSES.has(raw.list) ? (raw.list as AniListStatus) : undefined,
    page: Math.max(1, Number(raw.page) || 1),
  };
}

export class LibraryKeyCache {
  private readonly cache = new Map<string, { at: number; keys: Set<string> }>();
  private readonly anime = new KeptAnswers<boolean>();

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

  /** Without an anime library, anime stays with the movies and TV shows. */
  async hasAnime({ userId, jellyfinToken }: DiscoverSession): Promise<boolean> {
    const { jellyfin } = this;
    if (!jellyfin) return true;
    return this.anime
      .get(userId, CATEGORIES_TTL_MS, async () => {
        const views = await jellyfin.getUserViews(userId, jellyfinToken);
        return listCategories(readLibraries(views, this.getLibraryUses?.())).includes('anime');
      })
      .catch(() => true);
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

const mediaTypeOf = ({ format }: DiscoverMediaDto) =>
  format === 'movie' || format === 'anime-movie' ? 'movie' : 'tv';

/** What does not belong to the open tab, or is in the library already. */
function buildHidden(
  tab: DiscoverTab,
  libraryKeys: Set<string>,
  isAnime: ((key: string, item: DiscoverMediaDto) => boolean) | undefined
): (item: DiscoverMediaDto) => boolean {
  const wanted = tab === 'movies' ? 'movie' : tab === 'tv' ? 'tv' : undefined;
  return (item) => {
    const type = mediaTypeOf(item);
    const key = tmdbMediaKey(type, item.tmdbId);
    return (
      (wanted !== undefined && type !== wanted) ||
      libraryKeys.has(key) ||
      Boolean(isAnime?.(key, item))
    );
  };
}

type QueryDeps = Pick<DiscoverQueryDeps, 'seerr' | 'anime' | 'animeIds' | 'history' | 'library'>;

async function listAnime(
  { anime, history, library }: QueryDeps,
  libraryKeys: Set<string>,
  { page, q, list, ...options }: ParsedDiscoverQuery,
  userId: string
): Promise<DiscoverPageDto> {
  // Of a title with cards, only the entries that are there are in the library
  const titles = [...libraryKeys].filter(
    (key) => !library?.usesAniList(key.startsWith('movie:') ? 'anime-movie' : 'anime-series')
  );
  const [ids, withoutIds] = await Promise.all([
    list ? history?.listIds(userId, list) : undefined,
    titles.length > 0 ? anime.findEntries(titles) : [],
  ]);
  const cards = options.onlyNotInLibrary ? (library?.listShown(userId) ?? []) : [];
  return anime.list(page, { ...options, query: q, ids, withoutIds: [...withoutIds, ...cards] });
}

/** AniList knows anime, TMDB everything else. They are never in one list. */
export async function executeDiscoverQuery(
  deps: QueryDeps,
  keyCache: LibraryKeyCache,
  query: ParsedDiscoverQuery,
  session: DiscoverSession
): Promise<DiscoverPageDto> {
  const { tab, q, page, sort, dir, status, season } = query;
  const libraryKeys = query.onlyNotInLibrary ? await keyCache.load(session) : new Set<string>();
  if (tab === 'anime') return listAnime(deps, libraryKeys, query, session.userId);

  const [hasAnime] = await Promise.all([keyCache.hasAnime(session), deps.animeIds.load()]);
  const isAnime = (key: string, item: DiscoverMediaDto) =>
    item.category === 'anime' || deps.animeIds.has(key);
  const exclude = buildHidden(tab, libraryKeys, hasAnime ? isAnime : undefined);
  if (q) return deps.seerr.search(q, page, exclude, { tab, status, season });
  if (tab === 'titles') return { items: [], page: 1, totalPages: 1 };
  return deps.seerr.discover(tab, page, { sort, dir, status, season, exclude });
}
