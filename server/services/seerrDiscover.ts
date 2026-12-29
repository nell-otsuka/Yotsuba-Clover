import { normalizeTitleWords, type SpecialMovieHint } from './specialsClassifier.js';
import { seasonRange, shiftIsoDays } from './seerrMapper.js';
import type {
  DiscoverSortMode,
  DiscoverStatusFilter,
  SeerrResultDto,
  SortDirection,
} from './seerrTypes.js';

interface DiscoverEndpointOptions {
  mediaType: 'movie' | 'tv';
  page: number;
  sort: DiscoverSortMode;
  dir: SortDirection;
  status: DiscoverStatusFilter;
  season: string;
  todayIso?: string;
}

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

  applySortParams(params, opts);
  applyStatusDateParams(params, opts, todayIso);
  applySeasonRangeParams(params, opts.mediaType, opts.season);

  const base = opts.mediaType === 'movie' ? '/api/v1/discover/movies' : '/api/v1/discover/tv';
  return `${base}?${params.toString()}`;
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
