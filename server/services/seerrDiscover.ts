import { MAX_UPSTREAM_PAGES, type UpstreamPage } from './discoverPaginator.js';
import { normalizeTitleWords, type SpecialMovieHint } from './specialsClassifier.js';
import { seasonRange, shiftIsoDays } from './seerrMapper.js';
import type {
  DiscoverMediaDto,
  DiscoverSortMode,
  DiscoverStatusFilter,
  SeerrResultDto,
  SortDirection,
} from './seerrTypes.js';

export interface DiscoverEndpointOptions {
  mediaType: 'movie' | 'tv';
  page: number;
  genreIds: number[];
  sort: DiscoverSortMode;
  dir: SortDirection;
  status: DiscoverStatusFilter;
  season: string;
  language?: string;
  todayIso?: string;
}

export interface AnimeUpstreamOptions {
  upstreamPage: number;
  sort: DiscoverSortMode;
  dir: SortDirection;
  status: DiscoverStatusFilter;
  season: string;
}

type FetchPageFn = (
  endpoint: string,
  fallbackType: 'movie' | 'tv',
  page: number,
  statusHint?: string
) => Promise<UpstreamPage<DiscoverMediaDto>>;

export function statusHintFor(
  mediaType: 'movie' | 'tv',
  status: DiscoverStatusFilter
): string | undefined {
  if (mediaType === 'movie') return status === 'finished' ? 'Released' : undefined;
  return status === 'releasing' ? 'Releasing' : status === 'finished' ? 'Finished' : undefined;
}

function applySortParams(params: URLSearchParams, opts: DiscoverEndpointOptions): void {
  if (opts.sort === 'rating') {
    params.set('sortBy', `vote_average.${opts.dir}`);
    if (opts.status !== 'upcoming') {
      params.set('voteCountGte', opts.mediaType === 'movie' ? '200' : '100');
    }
    return;
  }
  if (opts.sort === 'newest') {
    const field = opts.mediaType === 'movie' ? 'primary_release_date' : 'first_air_date';
    params.set('sortBy', `${field}.${opts.dir}`);
    return;
  }
  params.set('sortBy', `popularity.${opts.dir}`);
}

function applyStatusDateParams(
  params: URLSearchParams,
  opts: DiscoverEndpointOptions,
  todayIso: string
): void {
  const key = opts.mediaType === 'movie' ? 'primaryReleaseDate' : 'firstAirDate';
  if (opts.status === 'upcoming') {
    params.set(`${key}Gte`, shiftIsoDays(todayIso, 1));
    return;
  }
  if (opts.status === 'releasing') {
    if (opts.mediaType === 'movie') params.set(`${key}Gte`, shiftIsoDays(todayIso, -45));
    else params.set('status', '0');
    params.set(`${key}Lte`, todayIso);
    return;
  }
  if (opts.status === 'finished') {
    if (opts.mediaType === 'tv') params.set('status', '3|4');
    params.set(`${key}Lte`, todayIso);
    return;
  }
  if (opts.sort === 'newest' && !opts.season) {
    if (opts.dir === 'asc') params.set(`${key}Gte`, '1900-01-01');
    params.set(`${key}Lte`, todayIso);
  }
}

function applySeasonRangeParams(
  params: URLSearchParams,
  mediaType: 'movie' | 'tv',
  season: string
): void {
  const range = seasonRange(season);
  if (!range) return;
  const key = mediaType === 'movie' ? 'primaryReleaseDate' : 'firstAirDate';
  const from = params.get(`${key}Gte`) ?? '';
  const to = params.get(`${key}Lte`) ?? range.to;
  params.set(`${key}Gte`, from > range.from ? from : range.from);
  params.set(`${key}Lte`, to < range.to ? to : range.to);
}

export function buildDiscoverEndpoint(opts: DiscoverEndpointOptions): string {
  const todayIso = opts.todayIso ?? new Date().toISOString().slice(0, 10);
  const params = new URLSearchParams({ page: String(opts.page) });
  if (opts.genreIds.length > 0) params.set('genre', opts.genreIds.join(','));
  if (opts.language) params.set('language', opts.language);

  applySortParams(params, opts);
  applyStatusDateParams(params, opts, todayIso);
  applySeasonRangeParams(params, opts.mediaType, opts.season);

  const base = opts.mediaType === 'movie' ? '/api/v1/discover/movies' : '/api/v1/discover/tv';
  return `${base}?${params.toString()}`;
}

function interleaveUnique(a: DiscoverMediaDto[], b: DiscoverMediaDto[]): DiscoverMediaDto[] {
  const out: DiscoverMediaDto[] = [];
  const seen = new Set<string>();
  const maxLen = Math.max(a.length, b.length);
  for (let i = 0; i < maxLen; i++) {
    if (i < a.length && !seen.has(a[i].id)) {
      seen.add(a[i].id);
      out.push(a[i]);
    }
    if (i < b.length && !seen.has(b[i].id)) {
      seen.add(b[i].id);
      out.push(b[i]);
    }
  }
  return out;
}

function compareReleaseDates(a: DiscoverMediaDto, b: DiscoverMediaDto, ascending: boolean): number {
  const da = a.releaseDate || '';
  const db = b.releaseDate || '';
  if (!da && !db) return 0;
  if (!da) return 1;
  if (!db) return -1;
  return ascending ? da.localeCompare(db) : db.localeCompare(da);
}

function sortAnimeItems(
  items: DiscoverMediaDto[],
  sort: DiscoverSortMode,
  dir: SortDirection
): void {
  if (sort === 'newest') {
    const ascending = dir === 'asc';
    items.sort((a, b) => compareReleaseDates(a, b, ascending));
  } else if (sort === 'rating') {
    items.sort((a, b) => (dir === 'asc' ? a.rating - b.rating : b.rating - a.rating));
  }
}

function unwrapAnimeSettled(
  tvSettled: PromiseSettledResult<UpstreamPage<DiscoverMediaDto>>,
  movieSettled: PromiseSettledResult<UpstreamPage<DiscoverMediaDto> | null>,
  includeMovies: boolean
): { tv: UpstreamPage<DiscoverMediaDto> | null; movie: UpstreamPage<DiscoverMediaDto> | null } {
  const tvOk = tvSettled.status === 'fulfilled' ? tvSettled.value : null;
  const movieOk = movieSettled.status === 'fulfilled' ? movieSettled.value : null;
  const failed =
    tvSettled.status === 'rejected' ||
    (includeMovies && movieSettled.status === 'rejected') ||
    (!tvOk && !movieOk);
  if (failed) {
    const reason =
      tvSettled.status === 'rejected'
        ? tvSettled.reason
        : movieSettled.status === 'rejected'
          ? movieSettled.reason
          : new Error('Failed to load anime titles');
    throw reason instanceof Error ? reason : new Error(String(reason));
  }
  return { tv: tvOk, movie: movieOk };
}

export async function fetchAnimeUpstreamPage(
  opts: AnimeUpstreamOptions,
  fetchPage: FetchPageFn
): Promise<UpstreamPage<DiscoverMediaDto>> {
  const { upstreamPage, sort, dir, status, season } = opts;
  const includeMovies = status !== 'releasing';
  const tvEndpoint = buildDiscoverEndpoint({
    mediaType: 'tv',
    page: upstreamPage,
    genreIds: [16],
    sort,
    dir,
    status,
    season,
    language: 'ja',
  });
  const movieEndpoint = buildDiscoverEndpoint({
    mediaType: 'movie',
    page: upstreamPage,
    genreIds: [16],
    sort,
    dir,
    status,
    season,
    language: 'ja',
  });

  const [tvSettled, movieSettled] = await Promise.allSettled([
    fetchPage(tvEndpoint, 'tv', upstreamPage, statusHintFor('tv', status)),
    includeMovies
      ? fetchPage(movieEndpoint, 'movie', upstreamPage, statusHintFor('movie', status))
      : Promise.resolve(null),
  ]);

  const { tv, movie } = unwrapAnimeSettled(tvSettled, movieSettled, includeMovies);
  const items = interleaveUnique(tv?.items ?? [], movie?.items ?? []);
  sortAnimeItems(items, sort, dir);

  const totalPages = Math.min(
    MAX_UPSTREAM_PAGES,
    Math.max(1, tv?.totalPages ?? 0, movie?.totalPages ?? 0)
  );
  const rawCount = (tv?.rawCount ?? 0) + (movie?.rawCount ?? 0);
  return { items, totalPages, rawCount };
}

export function matchRelatedMovieResults(
  results: SeerrResultDto[],
  seriesNames: string[]
): SpecialMovieHint[] {
  const out: SpecialMovieHint[] = [];
  for (const item of results) {
    if (item.mediaType !== 'movie') continue;
    const rawTitles = [
      ...new Set([item.title, item.originalTitle].map((t) => t?.trim() ?? '').filter(Boolean)),
    ];
    const matchesSeries = rawTitles.some((raw) => {
      const padded = ` ${normalizeTitleWords(raw)} `;
      return seriesNames.some((seriesName) => padded.includes(` ${seriesName} `));
    });
    if (!matchesSeries) continue;
    out.push({
      titles: rawTitles,
      airDate: (item.releaseDate ?? '').trim().slice(0, 10),
      matchByTitle: true,
    });
  }
  return out;
}
