import { areNamesClose } from './anilistPublic.js';
import { fetchAniList } from './anilistRequest.js';
import type { ArtworkOption } from './artworkFinder.js';
import type { ArtworkMediaType, ArtworkSlot } from '../store/artworkStore.js';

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
    startDate?: string | null;
    posterImage?: KitsuImageSet | null;
    coverImage?: KitsuImageSet | null;
  };
}

interface JikanImageVariants {
  image_url?: string | null;
  large_image_url?: string | null;
}

interface JikanAnimeNode {
  mal_id?: number;
  title?: string;
  title_english?: string | null;
  title_japanese?: string | null;
  year?: number | null;
  aired?: { prop?: { from?: { year?: number | null } } };
  images?: { jpg?: JikanImageVariants; webp?: JikanImageVariants };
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

function matchesTarget(
  names: (string | null | undefined)[],
  candidateYear: number | undefined,
  query: ExternalArtworkQuery
): boolean {
  if (!query.exact) return true;
  const targets = [query.name, query.originalName].filter((s): s is string => Boolean(s?.trim()));
  const nameHit = names.some((n) => targets.some((t) => areNamesClose(n, t)));
  if (!nameHit) return false;
  if (query.year && candidateYear) return Math.abs(candidateYear - query.year) <= 1;
  return true;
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
      if (!matchesTarget(names, year, query)) continue;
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
  if (!matchesTarget(names, year, query)) return null;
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

function pickJikanImage(images?: { jpg?: JikanImageVariants; webp?: JikanImageVariants }) {
  const full = images?.jpg?.large_image_url || images?.webp?.large_image_url || images?.jpg?.image_url || '';
  if (!full) return null;
  const thumbnailUrl = images?.jpg?.image_url || images?.webp?.image_url || full;
  return { url: full, thumbnailUrl };
}

function mapJikanNode(
  node: JikanAnimeNode,
  query: ExternalArtworkQuery
): { malId?: number; option: ArtworkOption | null } | null {
  const names = [node.title, node.title_english, node.title_japanese];
  const year = node.year ?? node.aired?.prop?.from?.year ?? undefined;
  if (!matchesTarget(names, year, query)) return null;
  const picked = pickJikanImage(node.images);
  const option = picked
    ? {
        ...picked,
        provider: 'MyAnimeList',
        width: 0,
        height: 0,
        rating: 0,
        caption: describeTitle(node.title_english || node.title, year),
      }
    : null;
  return { malId: node.mal_id, option };
}

async function fetchJikanPictures(
  malId: number,
  caption: string | undefined,
  fetchFn: typeof globalThis.fetch
): Promise<ArtworkOption[]> {
  const pics = await fetchJson<{ data?: { jpg?: JikanImageVariants; webp?: JikanImageVariants }[] }>(
    `https://api.jikan.moe/v4/anime/${malId}/pictures`,
    {},
    fetchFn
  );
  const out: ArtworkOption[] = [];
  for (const pic of pics?.data ?? []) {
    const picked = pickJikanImage(pic);
    if (!picked) continue;
    out.push({ ...picked, provider: 'MyAnimeList', width: 0, height: 0, rating: 0, caption });
  }
  return out;
}

async function fetchJikanArtwork(
  query: ExternalArtworkQuery,
  type: ArtworkSlot,
  fetchFn: typeof globalThis.fetch
): Promise<ArtworkOption[]> {
  if (type !== 'Primary') return [];
  const searchUrl = `https://api.jikan.moe/v4/anime?q=${encodeURIComponent(query.name)}&limit=8&sfw=true`;
  const json = await fetchJson<{ data?: JikanAnimeNode[] }>(searchUrl, {}, fetchFn);
  const matched = (json?.data ?? [])
    .map((node) => mapJikanNode(node, query))
    .filter((entry): entry is { malId?: number; option: ArtworkOption | null } => entry !== null);

  const out = matched
    .map((entry) => entry.option)
    .filter((opt): opt is ArtworkOption => opt !== null);

  const topMalId = matched.find((entry) => entry.malId)?.malId;
  if (query.exact && topMalId) {
    const extra = await fetchJikanPictures(topMalId, describeTitle(query.name, query.year), fetchFn);
    out.push(...extra);
  }
  return out;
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
    .filter((s): s is TvMazeShow => Boolean(s?.id) && matchesTarget([s?.name], yearFromDate(s?.premiered), query));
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

/** Queries public artwork sources (AniList, Kitsu, MyAnimeList, TVMaze) in parallel. */
export async function fetchExternalArtwork(
  query: ExternalArtworkQuery,
  type: ArtworkSlot,
  deps: ArtworkSourceDeps = {}
): Promise<ArtworkOption[]> {
  const cleanName = query.name.trim();
  if (!cleanName) return [];
  const normalized: ExternalArtworkQuery = { ...query, name: cleanName };
  const fetchFn = deps.fetch ?? globalThis.fetch;

  const results = await Promise.all([
    fetchAniListArtwork(normalized, type, deps),
    fetchKitsuArtwork(normalized, type, fetchFn),
    fetchJikanArtwork(normalized, type, fetchFn),
    fetchTvMazeArtwork(normalized, type, fetchFn),
  ]);
  return results.flat();
}
