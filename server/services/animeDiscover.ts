import { mapLimit } from '../utils/mapLimit.js';
import { TitleAnswers } from '../utils/titleAnswers.js';
import { MIN_TAG_RANK } from '../store/animeGenreStore.js';
import type { AnimeIds } from './animeIds.js';
import {
  ANILIST_PAGE,
  AnimeNode,
  askAniList,
  DatedEntry,
  findUnlinkedTitle,
  NODE_FIELDS,
  toDayNumber,
} from './anilistPublic.js';
import { DISCOVER_PAGE_SIZE, DiscoverPaginator, UpstreamPage } from './discoverPaginator.js';
import {
  defaultDiscoverSortDir,
  DiscoverMediaDto,
  DiscoverOptions,
  DiscoverPageDto,
  seasonRange,
  SeerrClient,
} from './seerrClient.js';

const GENRES = [
  'Action',
  'Adventure',
  'Comedy',
  'Drama',
  'Ecchi',
  'Fantasy',
  'Horror',
  'Mahou Shoujo',
  'Mecha',
  'Music',
  'Mystery',
  'Psychological',
  'Romance',
  'Sci-Fi',
  'Slice of Life',
  'Sports',
  'Supernatural',
  'Thriller',
];
/** The tags people look for. AniList has some hundred more. */
const TAGS = [
  'Coming of Age',
  'Crime',
  'Cyberpunk',
  'Food',
  'Found Family',
  'Historical',
  'Isekai',
  'Iyashikei',
  'Josei',
  'Magic',
  'Martial Arts',
  'Military',
  'Mythology',
  'Post-Apocalyptic',
  'Revenge',
  'School',
  'Seinen',
  'Shoujo',
  'Shounen',
  'Space',
  'Super Power',
  'Survival',
  'Time Loop',
  'Travel',
  'Urban Fantasy',
  'Video Games',
  'War',
  'Youkai',
  'Yuri',
];
/** What Discover can filter anime by, with the same names the titles have. */
export function listAnimeGenres(chosen = ''): string[] {
  const others = chosen && chosen !== 'All' ? [chosen] : [];
  return [...new Set([...GENRES, ...TAGS, ...others])].sort((a, b) => a.localeCompare(b));
}

const KEPT_MS = 60 * 60_000;
const TITLE_TTL_MS = 24 * 60 * 60_000;
const PARALLEL_TITLES = 8;
/** With fewer people, a few votes make a title the best of all. */
const MIN_POPULARITY_FOR_RATING = 5000;
/** TMDB and AniList often disagree by some days, but never by a season. */
const SAME_START_MS = 45 * 24 * 60 * 60_000;
/** Everything else without a link is an extra of something. */
const WITH_OWN_PAGE = new Set(['TV', 'TV_SHORT', 'ONA', 'MOVIE']);

const STATUS = { releasing: 'RELEASING', finished: 'FINISHED', upcoming: 'NOT_YET_RELEASED' };
const SORT = { popular: 'POPULARITY', rating: 'SCORE', newest: 'START_DATE' };

type Filters = Record<string, string | number | number[]>;

export interface AnimeDiscoverOptions extends DiscoverOptions {
  /** Only these entries, from the list of a user. */
  ids?: number[];
  /** Only what matches this, best match first. */
  query?: string;
}

function buildGenreFilter(genre: string): Filters {
  if (!genre || genre === 'All') return {};
  return GENRES.includes(genre) ? { genre } : { tag: genre, minimumTagRank: MIN_TAG_RANK };
}

function buildDateFilters(
  options: AnimeDiscoverOptions,
  order: string,
  today: string
): Filters {
  const { sort = 'newest', status = 'all', season, ids, query } = options;
  const range = seasonRange(season);
  const isGlobalBrowse = !ids && !query;
  // Without a season, the newest are those that are out. A list is always shown whole
  const isOut = isGlobalBrowse && sort === 'newest' && !range && status !== 'upcoming';
  const before = range ? toDayNumber(range.to, 1) : isOut ? toDayNumber(today, 1) : undefined;
  const needsMinDate = isGlobalBrowse && !range && sort === 'newest' && order === '';
  return {
    ...(range ? { startDate_greater: toDayNumber(range.from, -1) } : {}),
    // Entries without any date come first otherwise
    ...(needsMinDate ? { startDate_greater: 19000101 } : {}),
    ...(before ? { startDate_lesser: before } : {}),
  };
}

export function buildAnimeFilters(
  options: AnimeDiscoverOptions,
  today = new Date().toISOString().slice(0, 10)
): Filters {
  const { genre = '', sort = 'newest', dir, status = 'all', ids, query } = options;
  const order = (dir ?? defaultDiscoverSortDir(sort, status)) === 'asc' ? '' : '_DESC';
  const needsMinPopularity = !ids && !query && sort === 'rating' && status !== 'upcoming';
  return {
    ...(query ? { search: query } : {}),
    ...(ids ? { id_in: ids } : {}),
    ...buildGenreFilter(genre),
    sort: query ? 'SEARCH_MATCH' : `${SORT[sort]}${order}`,
    ...(status !== 'all' ? { status: STATUS[status] } : {}),
    ...buildDateFilters(options, order, today),
    ...(needsMinPopularity ? { popularity_greater: MIN_POPULARITY_FOR_RATING } : {}),
  };
}

const TYPES: Record<string, string> = {
  search: 'String',
  id_in: '[Int]',
  genre: 'String',
  tag: 'String',
  minimumTagRank: 'Int',
  sort: '[MediaSort]',
  status: 'MediaStatus',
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
      media(type: ANIME, isAdult: false, ${values}) { ${NODE_FIELDS} }
    }
  }`;
}

/** A later season is its own entry on AniList, but the title is as old as its first one. */
function isFirstPart(entry: Pick<DatedEntry, 'startDate'>, releaseDate: string): boolean {
  const { year, month, day } = entry.startDate;
  if (!year || !releaseDate) return true;
  const start = Date.UTC(year, (month ?? 1) - 1, day ?? 1);
  if (!month) return releaseDate.startsWith(String(year));
  return Math.abs(start - Date.parse(releaseDate)) <= SAME_START_MS;
}

/** Discover for what only AniList knows: genres and tags of anime, and the list of a user. */
export class AnimeDiscover {
  private readonly paginator: DiscoverPaginator<DiscoverMediaDto>;
  private readonly titles = new TitleAnswers<DiscoverMediaDto | null>(TITLE_TTL_MS, 2000);

  constructor(
    private readonly seerr: Pick<SeerrClient, 'getTitle' | 'search'>,
    private readonly animeIds: Pick<AnimeIds, 'load' | 'findTitle'>,
    pageSize = DISCOVER_PAGE_SIZE
  ) {
    this.paginator = new DiscoverPaginator(pageSize, KEPT_MS);
  }

  async list(page: number, options: AnimeDiscoverOptions): Promise<DiscoverPageDto> {
    const genres = listAnimeGenres(options.genre);
    // AniList would answer with everything
    if (options.ids?.length === 0) return { items: [], page: 1, totalPages: 1, genres };
    const filters = buildAnimeFilters(options);
    const isByDate = options.sort !== 'popular' && options.sort !== 'rating';
    // On a list, a later season stands for the title as well
    const needsFirst = !options.ids && !options.query && (isByDate || Boolean(options.season));
    const packed = await this.paginator.getPage(
      JSON.stringify(filters),
      page,
      (upstream) => this.fetchPage(filters, upstream, needsFirst),
      options.exclude
    );
    return { ...packed, genres };
  }

  private async fetchPage(
    filters: Filters,
    page: number,
    onlyFirstParts: boolean
  ): Promise<UpstreamPage<DiscoverMediaDto>> {
    await this.animeIds.load();
    const { media, hasMore } = await askAniList<AnimeNode>(buildQuery(filters), {
      ...filters,
      page,
    });
    const found = new Map<number, DiscoverMediaDto>();
    await mapLimit(media, PARALLEL_TITLES, async (entry) => {
      const key = this.animeIds.findTitle(entry.id);
      if (!key && !WITH_OWN_PAGE.has(entry.format ?? '')) return;
      const [type, id] = (key?.split(':') ?? []) as ['movie' | 'tv', string];
      const item = await this.titles
        .get(key ?? `anilist:${entry.id}`, () =>
          key ? this.seerr.getTitle(type, Number(id)) : findUnlinkedTitle(this.seerr, entry)
        )
        .catch(() => null);
      if (!item?.poster || (onlyFirstParts && !isFirstPart(entry, item.releaseDate))) return;
      found.set(entry.id, item);
    });
    const inOrder = media.flatMap(({ id }) => found.get(id) ?? []);
    return {
      items: inOrder,
      totalPages: hasMore ? page + 1 : page,
      rawCount: media.length,
      isOpenEnded: true,
    };
  }
}
