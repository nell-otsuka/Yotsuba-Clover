import { cardIdOf } from './animeCards.js';
import type { AnimeFamily } from './animeFamily.js';
import type { AnimeIds } from './animeIds.js';
import type { AnimeLinks } from './animeLinks.js';
import { normalizeTitle } from './anilistMatcher.js';
import {
  ANILIST_PAGE,
  AnimeNode,
  askAniList,
  NODE_FIELDS,
  startOf,
  toDayNumber,
} from './anilistPublic.js';
import {
  defaultDiscoverSortDir,
  DiscoverMediaDto,
  DiscoverOptions,
  DiscoverPageDto,
} from './seerrClient.js';
import { KeptAnswers, LIST_TTL_MS, normalizeSearch, SEARCH_TTL_MS } from '../utils/keptAnswers.js';

/** With fewer people, a few votes make a title the best of all. */
const MIN_POPULARITY_FOR_RATING = 5000;

const STATUS = { releasing: 'RELEASING', finished: 'FINISHED', upcoming: 'NOT_YET_RELEASED' };
const STATUS_NAMES: Record<string, string> = {
  RELEASING: 'Releasing',
  FINISHED: 'Finished',
  NOT_YET_RELEASED: 'Upcoming',
  CANCELLED: 'Canceled',
  HIATUS: 'On Hiatus',
};

type Filters = Record<string, string | number | number[] | string[]>;

interface AnimeCardNode extends AnimeNode {
  status: string | null;
  averageScore: number | null;
  popularity?: number | null;
  genres: string[] | null;
  coverImage: { extraLarge: string | null } | null;
  bannerImage: string | null;
}

export interface AnimeDiscoverOptions extends DiscoverOptions {
  /** Only these entries, from the list of a user. */
  ids?: number[];
  /** All but these entries. */
  withoutIds?: number[];
  /** Only what matches this, best match first. */
  query?: string;
}

function buildSort({ sort = 'popular', dir, status = 'all', query }: AnimeDiscoverOptions): string[] {
  if (query) return ['SEARCH_MATCH'];
  const isDown = (dir ?? defaultDiscoverSortDir(sort, status)) === 'desc';
  const order = isDown ? '_DESC' : '';
  if (sort === 'rating') return [`SCORE${order}`];
  if (sort === 'newest') return [`START_DATE${order}`];
  // Popular right now, as on TMDB. What nobody talks about any more goes by all people it has
  return isDown ? ['TRENDING_DESC', 'POPULARITY_DESC'] : ['POPULARITY'];
}

function buildSeasonFilter(season = ''): Filters {
  const [, year, name] = /^((?:19|20)\d{2})(?:-(winter|spring|summer|fall))?$/.exec(season) ?? [];
  if (!year) return {};
  return { seasonYear: Number(year), ...(name ? { season: name.toUpperCase() } : {}) };
}

/** What keeps entries nobody looks for out of the way. */
function buildBrowseLimits(options: AnimeDiscoverOptions, today: string): Filters {
  const { sort = 'popular', status = 'all', season, ids, query } = options;
  // A list and a search are always shown whole
  if (ids || query) return {};
  const isUpcoming = status === 'upcoming';
  if (sort === 'rating') return isUpcoming ? {} : { popularity_greater: MIN_POPULARITY_FOR_RATING };
  if (sort !== 'newest' || season) return {};
  return {
    // Sorted by day, entries without one come first otherwise, in both directions
    startDate_greater: isUpcoming ? toDayNumber(today, -1) : 19000101,
    ...(isUpcoming ? {} : { startDate_lesser: toDayNumber(today, 1) }),
    ...(status === 'all' ? { status_in: ['RELEASING', 'FINISHED', 'HIATUS'] } : {}),
  };
}

export function buildAnimeFilters(
  options: AnimeDiscoverOptions,
  today = new Date().toISOString().slice(0, 10)
): Filters {
  const { status = 'all', season, ids, withoutIds, query } = options;
  return {
    sort: buildSort(options),
    ...(query ? { search: normalizeSearch(query) } : {}),
    ...(ids ? { id_in: ids } : {}),
    ...(withoutIds?.length ? { id_not_in: withoutIds } : {}),
    ...(status !== 'all' ? { status: STATUS[status] } : {}),
    ...buildSeasonFilter(season),
    ...buildBrowseLimits(options, today),
  };
}

const TYPES: Record<string, string> = {
  search: 'String',
  id_in: '[Int]',
  id_not_in: '[Int]',
  sort: '[MediaSort]',
  status: 'MediaStatus',
  status_in: '[MediaStatus]',
  season: 'MediaSeason',
  seasonYear: 'Int',
  startDate_greater: 'FuzzyDateInt',
  startDate_lesser: 'FuzzyDateInt',
  popularity_greater: 'Int',
};

function buildQuery(filters: Filters): string {
  const names = Object.keys(filters);
  const types = names.map((name) => `$${name}: ${TYPES[name]}`).join(', ');
  const values = names.map((name) => `${name}: $${name}`).join(', ');
  return `query ($page: Int, ${types}) {
    Page(page: $page, perPage: ${ANILIST_PAGE}) {
      pageInfo { hasNextPage }
      media(type: ANIME, isAdult: false, format_not: MUSIC, ${values}) {
        ${NODE_FIELDS} status averageScore popularity genres coverImage { extraLarge } bannerImage
      }
    }
  }`;
}

const nameOf = ({ english, romaji, native }: AnimeNode['title']) =>
  english || romaji || native || 'Untitled';

/** Whether a name has the words in it, also as a part of a longer word. */
function hasName({ english, romaji, native }: AnimeNode['title'], query: string): boolean {
  const join = (name: string) => normalizeTitle(name).replaceAll(' ', '');
  const wanted = join(query);
  return [english, romaji, native].some((name) => name && join(name).includes(wanted));
}

/** Discover for anime. Every entry of AniList is a title of its own. */
export class AnimeDiscover {
  private readonly pages = new KeptAnswers<{ media: AnimeCardNode[]; hasMore: boolean }>();

  constructor(
    private readonly animeIds: Pick<AnimeIds, 'load' | 'listEntries'>,
    private readonly links: Pick<AnimeLinks, 'get' | 'find'>,
    /** Whether an entry is a card of its own in the library too. */
    private readonly usesCards: (format: 'anime-series' | 'anime-movie') => boolean = () => false,
    private readonly family?: Pick<AnimeFamily, 'find'>
  ) {}

  async list(page: number, options: AnimeDiscoverOptions): Promise<DiscoverPageDto> {
    // AniList would answer with everything
    if (options.ids?.length === 0) return { items: [], page: 1, totalPages: 1 };
    const filters = buildAnimeFilters(options);
    const [{ media: found, hasMore }, series] = await Promise.all([
      this.ask(page, filters),
      options.query ? this.findSeries(options.query, options) : [],
      this.animeIds.load(),
    ]);
    const media = options.query ? this.addSeries(found, series, page, options.query) : found;
    return {
      items: media.map((entry) => this.toCard(entry)),
      page,
      totalPages: hasMore ? page + 1 : page,
    };
  }

  private ask(page: number, filters: Filters) {
    return this.pages.get(
      JSON.stringify([page, filters]),
      filters.search ? SEARCH_TTL_MS : LIST_TTL_MS,
      () => askAniList<AnimeCardNode>(buildQuery(filters), { ...filters, page }, true)
    );
  }

  /**
   * AniList only finds whole words, so "monogatari" does not find Nisemonogatari. The rest of the
   * series comes with the best match and the one most people know, whatever the filters hide.
   */
  private async findSeries(query: string, options: AnimeDiscoverOptions): Promise<AnimeCardNode[]> {
    if (!this.family) return [];
    try {
      const { media } = await this.ask(1, buildAnimeFilters({ query }));
      const [known] = [...media].sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));
      const ids = new Set<number>();
      for (const id of new Set([...media.slice(0, 1), ...(known ? [known] : [])].map((entry) => entry.id))) {
        if (!ids.has(id)) for (const other of await this.family.find(id)) ids.add(other);
      }
      const { ids: only, withoutIds = [], status, season } = options;
      const wanted = [...ids].filter((id) => (!only || only.includes(id)) && !withoutIds.includes(id));
      const parts = Array.from({ length: Math.ceil(wanted.length / ANILIST_PAGE) }, (_, i) =>
        wanted.slice(i * ANILIST_PAGE, (i + 1) * ANILIST_PAGE).sort((a, b) => a - b)
      );
      const pages = await Promise.all(parts.map((part) => this.ask(1, buildAnimeFilters({ ids: part, status, season }))));
      const dayOf = (entry: AnimeCardNode) => startOf(entry) || String(entry.startDate.year ?? '9999');
      return pages.flatMap((page) => page.media).sort((a, b) => dayOf(a).localeCompare(dayOf(b)));
    } catch (err) {
      console.warn('[discover] could not find the whole series:', err instanceof Error ? err.message : err);
      return [];
    }
  }

  /** Behind the best match when the name fits, otherwise after everything that was found. */
  private addSeries(found: AnimeCardNode[], series: AnimeCardNode[], page: number, query: string): AnimeCardNode[] {
    const own = new Set(series.map(({ id }) => id));
    if (page > 1) return found.filter(({ id }) => !own.has(id));
    const [first, ...others] = found;
    const named = series.filter(({ title }) => hasName(title, query));
    const all = [...(first ? [first] : []), ...named, ...others, ...series];
    return [...new Map(all.map((entry) => [entry.id, entry])).values()];
  }

  /** The entries of titles, by `tv:<TMDB id>` or `movie:<TMDB id>`. */
  async findEntries(titles: Iterable<string>): Promise<number[]> {
    await this.animeIds.load();
    return [...titles].flatMap((key) => this.animeIds.listEntries(key)).sort((a, b) => a - b);
  }

  /** The title an entry belongs to on TMDB. */
  async findTitle(id: number): Promise<string | null> {
    return (await this.links.find(id))?.key ?? null;
  }

  private describeLink(id: number, titleKey: string | undefined) {
    const isShared = Boolean(titleKey && this.animeIds.listEntries(titleKey).length > 1);
    return { id: `anilist-${id}`, anilist: { id, ...(titleKey ? { titleKey } : {}), isShared } };
  }

  private toCard(entry: AnimeCardNode): DiscoverMediaDto {
    const { id, title, startDate, coverImage } = entry;
    const titleKey = this.links.get(id)?.key;
    const poster = coverImage?.extraLarge ?? '';
    const isMovie = titleKey ? titleKey.startsWith('movie:') : entry.format === 'MOVIE';
    const isCard = this.usesCards(isMovie ? 'anime-movie' : 'anime-series');
    return {
      ...(isCard ? { id: cardIdOf(id), entryId: id } : this.describeLink(id, titleKey)),
      tmdbId: Number(titleKey?.split(':')[1] ?? 0),
      category: 'anime',
      format: (isCard ? isMovie : entry.format === 'MOVIE') ? 'anime-movie' : 'anime-series',
      title: nameOf(title),
      originalTitle: title.native ?? undefined,
      year: startDate.year ? String(startDate.year) : '',
      releaseDate: startOf(entry),
      rating: (entry.averageScore ?? 0) / 10,
      poster,
      backdrop: entry.bannerImage || poster,
      overview: '',
      genres: entry.genres ?? [],
      runtimeMin: 0,
      releaseStatus: STATUS_NAMES[entry.status ?? ''] ?? '',
      studio: '',
      libraryStatus: 'discover',
      inWatchlist: false,
      cast: [],
    };
  }
}
