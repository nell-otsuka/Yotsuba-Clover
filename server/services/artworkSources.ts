import { normalizeTitle } from './anilistMatcher.js';
import { fetchAniList } from './anilistRequest.js';
import type { ArtworkOption } from './artworkFinder.js';
import type { ArtworkMediaType, ArtworkSlot } from '../store/artworkStore.js';

/** The longest one source may take, with every question it has to ask. */
const SOURCE_TIMEOUT_MS = 4000;

export interface ExternalArtworkQuery {
  name: string;
  originalName?: string;
  mediaType?: ArtworkMediaType;
  year?: number;
  ids?: Record<string, string>;
  /** True when fetching artwork for one known title; false for free-text search. */
  exact?: boolean;
}

export interface ArtworkSourceDeps {
  fetch?: typeof globalThis.fetch;
  fetchAniList?: typeof fetchAniList;
}

interface AniListArtworkNode {
  title?: { english?: string | null; romaji?: string | null; native?: string | null };
  format?: string | null;
  startDate?: { year?: number | null };
  coverImage?: { extraLarge?: string | null; large?: string | null };
  bannerImage?: string | null;
}

interface KitsuImageMeta {
  dimensions?: { large?: { width?: number; height?: number }; original?: { width?: number; height?: number } };
}

interface KitsuImageSet {
  original?: string | null;
  large?: string | null;
  medium?: string | null;
  small?: string | null;
  meta?: KitsuImageMeta;
}

interface KitsuAnimeNode {
  attributes?: {
    canonicalTitle?: string;
    titles?: { en?: string; en_jp?: string; ja_jp?: string };
    subtype?: string | null;
    startDate?: string | null;
    posterImage?: KitsuImageSet | null;
    coverImage?: KitsuImageSet | null;
  };
}

interface TvMazeShow {
  id?: number;
  name?: string;
  premiered?: string | null;
}

interface TvMazeImage {
  type?: string;
  resolutions?: {
    original?: { url?: string; width?: number; height?: number };
    medium?: { url?: string; width?: number; height?: number };
  };
}

const ANILIST_ARTWORK_QUERY = `query ($search: String) {
  Page(perPage: 10) {
    media(search: $search, type: ANIME, isAdult: false, sort: SEARCH_MATCH) {
      title { english romaji native }
      format
      startDate { year }
      coverImage { extraLarge large }
      bannerImage
    }
  }
}`;

function describeTitle(name?: string | null, year?: number | null): string | undefined {
  const clean = name?.trim();
  if (clean && year) return `${clean} (${year})`;
  return clean || (year ? String(year) : undefined);
}

function yearFromDate(date?: string | null): number | undefined {
  const y = Number((date ?? '').slice(0, 4));
  return Number.isFinite(y) && y > 1900 ? y : undefined;
}

/** Whether something found by name is the wanted title: a sequel or a film of a series is not. */
function matchesTarget(
  candidate: { names: (string | null | undefined)[]; year?: number; isMovie: boolean },
  query: ExternalArtworkQuery
): boolean {
  if (!query.exact) return true;
  if (query.mediaType && candidate.isMovie !== (query.mediaType === 'movie')) return false;
  const targets = [query.name, query.originalName].map((n) => normalizeTitle(n ?? '')).filter(Boolean);
  if (!candidate.names.some((n) => targets.includes(normalizeTitle(n ?? '')))) return false;
  if (query.year && candidate.year) return Math.abs(candidate.year - query.year) <= 1;
  return true;
}

/** What a source found in time, or nothing. A slow or broken one never holds up the others. */
async function answerInTime(asking: Promise<ArtworkOption[]>): Promise<ArtworkOption[]> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<ArtworkOption[]>((resolve) => {
    timer = setTimeout(() => resolve([]), SOURCE_TIMEOUT_MS);
  });
  return Promise.race([asking.catch(() => []), late]).finally(() => clearTimeout(timer));
}

async function fetchJson<T>(
  url: string,
  init: RequestInit,
  fetchFn: typeof globalThis.fetch
): Promise<T | null> {
  try {
    const res = await fetchFn(url, { ...init, signal: AbortSignal.timeout(SOURCE_TIMEOUT_MS) });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function fetchAniListArtwork(
  query: ExternalArtworkQuery,
  type: ArtworkSlot,
  deps: ArtworkSourceDeps
): Promise<ArtworkOption[]> {
  try {
    const ask = deps.fetchAniList ?? fetchAniList;
    const res = await ask({
      query: ANILIST_ARTWORK_QUERY,
      variables: { search: query.name },
      timeoutMs: SOURCE_TIMEOUT_MS,
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { data?: { Page?: { media?: AniListArtworkNode[] } } };
    const nodes = json.data?.Page?.media ?? [];
    const out: ArtworkOption[] = [];
    for (const node of nodes) {
      const names = [node.title?.english, node.title?.romaji, node.title?.native];
      const year = node.startDate?.year ?? undefined;
      if (!matchesTarget({ names, year, isMovie: node.format === 'MOVIE' }, query)) continue;
      const caption = describeTitle(node.title?.english || node.title?.romaji, year);
      if (type === 'Primary') {
        const url = node.coverImage?.extraLarge || node.coverImage?.large || '';
        const thumb = node.coverImage?.large || url;
        if (url) out.push({ url, thumbnailUrl: thumb, provider: 'AniList', width: 0, height: 0, rating: 0, caption });
      } else if (node.bannerImage) {
        out.push({
          url: node.bannerImage,
          thumbnailUrl: node.bannerImage,
          provider: 'AniList',
          width: 0,
          height: 0,
          rating: 0,
          caption,
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}

function mapKitsuNode(
  node: KitsuAnimeNode,
  query: ExternalArtworkQuery,
  type: ArtworkSlot
): ArtworkOption | null {
  const attr = node.attributes;
  if (!attr) return null;
  const names = [attr.canonicalTitle, attr.titles?.en, attr.titles?.en_jp, attr.titles?.ja_jp];
  const year = yearFromDate(attr.startDate);
  if (!matchesTarget({ names, year, isMovie: attr.subtype === 'movie' }, query)) return null;
  const img = type === 'Primary' ? attr.posterImage : attr.coverImage;
  const full = img?.original || img?.large || '';
  if (!full) return null;
  const thumb = (type === 'Primary' ? img?.medium : img?.small) || img?.large || full;
  const dims = img?.meta?.dimensions?.original ?? img?.meta?.dimensions?.large;
  return {
    url: full,
    thumbnailUrl: thumb,
    provider: 'Kitsu',
    width: dims?.width || 0,
    height: dims?.height || 0,
    rating: 0,
    caption: describeTitle(attr.titles?.en || attr.canonicalTitle, year),
  };
}

async function fetchKitsuArtwork(
  query: ExternalArtworkQuery,
  type: ArtworkSlot,
  fetchFn: typeof globalThis.fetch
): Promise<ArtworkOption[]> {
  const url = `https://kitsu.io/api/edge/anime?filter[text]=${encodeURIComponent(query.name)}&page[limit]=8`;
  const json = await fetchJson<{ data?: KitsuAnimeNode[] }>(
    url,
    { headers: { Accept: 'application/vnd.api+json' } },
    fetchFn
  );
  return (json?.data ?? [])
    .map((node) => mapKitsuNode(node, query, type))
    .filter((opt): opt is ArtworkOption => opt !== null);
}

async function resolveTvMazeShows(
  query: ExternalArtworkQuery,
  fetchFn: typeof globalThis.fetch
): Promise<TvMazeShow[]> {
  if (query.exact && query.ids?.Tvdb) {
    const hit = await fetchJson<TvMazeShow>(
      `https://api.tvmaze.com/lookup/shows?thetvdb=${encodeURIComponent(query.ids.Tvdb)}`,
      {},
      fetchFn
    );
    if (hit?.id) return [hit];
  }
  if (query.exact && query.ids?.Imdb) {
    const hit = await fetchJson<TvMazeShow>(
      `https://api.tvmaze.com/lookup/shows?imdb=${encodeURIComponent(query.ids.Imdb)}`,
      {},
      fetchFn
    );
    if (hit?.id) return [hit];
  }
  const results = await fetchJson<{ show?: TvMazeShow }[]>(
    `https://api.tvmaze.com/search/shows?q=${encodeURIComponent(query.name)}`,
    {},
    fetchFn
  );
  const matched = (results ?? [])
    .map((r) => r.show)
    .filter((s): s is TvMazeShow => Boolean(s?.id) &&
      matchesTarget({ names: [s?.name], year: yearFromDate(s?.premiered), isMovie: false }, query)
    );
  return matched.slice(0, query.exact ? 1 : 3);
}

async function fetchTvMazeArtwork(
  query: ExternalArtworkQuery,
  type: ArtworkSlot,
  fetchFn: typeof globalThis.fetch
): Promise<ArtworkOption[]> {
  if (query.mediaType === 'movie') return [];
  const shows = await resolveTvMazeShows(query, fetchFn);
  if (shows.length === 0) return [];
  const wantedType = type === 'Primary' ? 'poster' : 'background';
  const lists = await Promise.all(
    shows.map(async (show) => {
      const imgs = await fetchJson<TvMazeImage[]>(
        `https://api.tvmaze.com/shows/${show.id}/images`,
        {},
        fetchFn
      );
      const caption = describeTitle(show.name, yearFromDate(show.premiered));
      const out: ArtworkOption[] = [];
      for (const img of imgs ?? []) {
        if (img.type !== wantedType) continue;
        const orig = img.resolutions?.original;
        if (!orig?.url) continue;
        out.push({
          url: orig.url,
          thumbnailUrl: img.resolutions?.medium?.url || orig.url,
          provider: 'TVMaze',
          width: orig.width || 0,
          height: orig.height || 0,
          rating: 0,
          caption,
        });
      }
      return out;
    })
  );
  return lists.flat();
}

/** Queries public artwork sources (AniList, Kitsu, TVMaze) in parallel. */
export async function fetchExternalArtwork(
  query: ExternalArtworkQuery,
  type: ArtworkSlot,
  deps: ArtworkSourceDeps = {}
): Promise<ArtworkOption[]> {
  const cleanName = query.name.trim() || query.originalName?.trim() || '';
  if (!cleanName) return [];
  const normalized: ExternalArtworkQuery = { ...query, name: cleanName };
  const fetchFn = deps.fetch ?? globalThis.fetch;

  const results = await Promise.all([
    answerInTime(fetchAniListArtwork(normalized, type, deps)),
    answerInTime(fetchKitsuArtwork(normalized, type, fetchFn)),
    answerInTime(fetchTvMazeArtwork(normalized, type, fetchFn)),
  ]);
  return results.flat();
}
