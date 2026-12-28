import { fetchFrom } from './arrRequest.js';
import {
  DISCOVER_PAGE_SIZE, DiscoverPaginator, MAX_UPSTREAM_PAGES, type UpstreamPage,
} from './discoverPaginator.js';
import type { ServiceKeyLoader } from './serviceKeyLoader.js';
import type { RelatedVideo } from './trailers.js';
import { normalizeTitleWords, type SpecialMovieHint } from './specialsClassifier.js';
import { Live, readLive } from '../utils/live.js';
import { TitleAnswers } from '../utils/titleAnswers.js';
import {
  deleteSeerrMediaRecord, fetchMediaDetail, isSeerrInitialized, mapArtworkDetail, pingSeerr,
} from './seerrDetail.js';
import {
  buildDiscoverEndpoint, fetchAnimeUpstreamPage, matchRelatedMovieResults, statusHintFor,
} from './seerrDiscover.js';
import {
  countReleased, defaultDiscoverSortDir, isSeerrItemAnime, mapSeerrItem,
  matchesSearchFilters, readRating, resolveReleaseStatus, seasonRange, usualRuntime,
} from './seerrMapper.js';
import {
  getDiscoverGenres, MOVIE_DISCOVER_GENRES, SeerrError, TMDB_GENRES, TV_DISCOVER_GENRES,
} from './seerrTypes.js';
import type {
  DiscoverMediaDto, DiscoverOptions, DiscoverPageDto, DiscoverSortMode, DiscoverStatusFilter,
  DiscoverTab, SearchFilters, SeerrArrServer, SeerrArtworkRaw, SeerrResultDto, SortDirection,
  TmdbDetailDto, TmdbDetailEpisodeDto,
} from './seerrTypes.js';

export {
  countReleased, defaultDiscoverSortDir, isSeerrItemAnime, matchesSearchFilters,
  readRating, resolveReleaseStatus, seasonRange, SeerrError, TMDB_GENRES, usualRuntime,
};
export type {
  DiscoverMediaDto, DiscoverOptions, DiscoverPageDto, DiscoverSortMode, DiscoverStatusFilter,
  DiscoverTab, SortDirection, TmdbDetailDto, TmdbDetailEpisodeDto,
};

const MAX_DISCOVER_PAGES = MAX_UPSTREAM_PAGES;
const MAX_DETAIL_CACHE = 200;
const RELATED_MOVIES_TTL_MS = 24 * 60 * 60_000;

function findDefault(servers: SeerrArrServer[]): SeerrArrServer {
  const server = servers.find((s) => s.isDefault && !s.is4k) ?? servers.find((s) => !s.is4k);
  if (!server) throw new Error('Seerr is not connected to this service');
  return server;
}

export class SeerrClient {
  private detailCache = new Map<string, { at: number; data: TmdbDetailDto }>();
  private relatedMovies = new TitleAnswers<SpecialMovieHint[]>(RELATED_MOVIES_TTL_MS);
  private paginator: DiscoverPaginator<DiscoverMediaDto>;

  constructor(
    private readonly address: Live<string>,
    private readonly keyLoader: ServiceKeyLoader,
    private readonly pageSize = DISCOVER_PAGE_SIZE
  ) {
    this.paginator = new DiscoverPaginator<DiscoverMediaDto>(pageSize);
  }

  /** After a service was added, changed or removed. Answers still on their way are not kept. */
  forget(): void {
    this.detailCache = new Map();
    this.relatedMovies = new TitleAnswers(RELATED_MOVIES_TTL_MS);
    this.paginator = new DiscoverPaginator(this.pageSize);
  }

  private get baseUrl(): string {
    return readLive(this.address);
  }

  /** False when this host has no Seerr. */
  get isOn(): boolean {
    return Boolean(this.baseUrl);
  }

  private async resolveHeaders() {
    if (!this.baseUrl) throw new Error('Seerr is not connected');
    let { seerr } = this.keyLoader.getKeys();
    if (!seerr && typeof this.keyLoader.ensureKeys === 'function') {
      ({ seerr } = await this.keyLoader.ensureKeys());
    }
    return { 'Content-Type': 'application/json', 'X-Api-Key': seerr };
  }

  private async fetchPage(
    endpoint: string,
    fallbackType: 'movie' | 'tv',
    page: number,
    statusHint?: string,
    requirePoster = true
  ): Promise<UpstreamPage<DiscoverMediaDto>> {
    const headers = await this.resolveHeaders();
    const res = await fetchFrom('Seerr', `${this.baseUrl}${endpoint}`, {
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new SeerrError(`Seerr has a problem (${res.status})`, res.status);
    const data = (await res.json()) as {
      results?: SeerrResultDto[];
      totalPages?: number;
      totalResults?: number;
    };
    const rawResults = data.results || [];
    const items = rawResults
      .map((r) => mapSeerrItem(r, fallbackType, statusHint))
      .filter((x): x is DiscoverMediaDto => Boolean(x && (!requirePoster || x.poster)));
    const rawTotal = Number(data.totalPages) || (rawResults.length > 0 ? page : 1);
    const totalPages =
      data.totalResults === 0 ? 1 : Math.min(MAX_DISCOVER_PAGES, Math.max(1, rawTotal));
    return { items, totalPages, rawCount: rawResults.length };
  }

  async discover(tab: DiscoverTab, page = 1, options: DiscoverOptions = {}): Promise<DiscoverPageDto> {
    const safePage = Math.min(MAX_DISCOVER_PAGES, Math.max(1, Math.floor(page) || 1));
    const sort: DiscoverSortMode = options.sort || 'newest';
    const status: DiscoverStatusFilter = options.status || 'all';
    const dir: SortDirection = options.dir || defaultDiscoverSortDir(sort, status);
    const season = seasonRange(options.season) ? options.season! : '';
    const genreName = options.genre && options.genre !== 'All' ? options.genre.trim() : '';
    const genres = getDiscoverGenres(tab);
    const exclude = options.exclude;

    if (tab === 'movies' || tab === 'tv') {
      const mediaType = tab === 'movies' ? 'movie' : 'tv';
      const genreId = genreName ? (mediaType === 'movie' ? MOVIE_DISCOVER_GENRES : TV_DISCOVER_GENRES)[genreName] : undefined;
      const packed = await this.paginator.getPage(
        `${tab}:${genreName}:${sort}:${dir}:${status}:${season}`,
        safePage,
        (u) =>
          this.fetchPage(
            buildDiscoverEndpoint({ mediaType, page: u, genreIds: genreId ? [genreId] : [], sort, dir, status, season }),
            mediaType, u, statusHintFor(mediaType, status)
          ),
        exclude
      );
      return { ...packed, genres };
    }

    if (tab === 'anime') {
      const packed = await this.paginator.getPage(
        `anime:${sort}:${dir}:${status}:${season}`,
        safePage,
        (u) => fetchAnimeUpstreamPage({ upstreamPage: u, sort, dir, status, season }, (ep, ft, pg, h) => this.fetchPage(ep, ft, pg, h)),
        exclude
      );
      return { ...packed, genres };
    }

    const packed = await this.paginator.getPage(
      'trending', safePage, (u) => this.fetchPage(`/api/v1/discover/trending?page=${u}`, 'movie', u), exclude
    );
    return { ...packed, genres: [] };
  }

  async search(
    query: string,
    page = 1,
    exclude?: (item: DiscoverMediaDto) => boolean,
    { tab = 'all', ...filters }: SearchFilters = {}
  ): Promise<DiscoverPageDto> {
    const safePage = Math.min(MAX_DISCOVER_PAGES, Math.max(1, Math.floor(page) || 1));
    const trimmed = query.trim();
    const needsStatus = tab === 'tv' && (filters.status === 'releasing' || filters.status === 'finished');
    const q = encodeURIComponent(trimmed);
    const packed = await this.paginator.getPage(
      `search:${needsStatus ? 'status:' : ''}${trimmed.toLowerCase()}`,
      safePage,
      async (u) => {
        const found = await this.fetchPage(`/api/v1/search?query=${q}&page=${u}`, 'movie', u, undefined, false);
        return needsStatus ? { ...found, items: await this.withStatus(found.items) } : found;
      },
      (item) => Boolean(exclude?.(item)) || !matchesSearchFilters(item, filters)
    );
    return { ...packed, genres: getDiscoverGenres(tab) };
  }

  /** The results of a search do not say whether a show is still running. */
  private async withStatus(items: DiscoverMediaDto[]): Promise<DiscoverMediaDto[]> {
    return Promise.all(
      items.map(async (item) => {
        if (item.category !== 'tv') return item;
        const detail = await this.getMediaDetail('tv', item.tmdbId).catch(() => null);
        return detail ? { ...item, releaseStatus: detail.releaseStatus } : item;
      })
    );
  }

  /** Searches Seerr for theatrical films matching a series title (cached 24h). */
  async findRelatedMovies(title: string, originalTitle?: string): Promise<SpecialMovieHint[]> {
    const trimmed = title.trim();
    if (!this.isOn || !trimmed) return [];
    const seriesNames = [trimmed, originalTitle?.trim() ?? '']
      .map(normalizeTitleWords)
      .filter((name) => name.length >= 4);
    if (seriesNames.length === 0) return [];
    const cacheKey = [...new Set(seriesNames)].sort().join('|');
    return this.relatedMovies.get(cacheKey, async (forget) => {
      try {
        const headers = await this.resolveHeaders();
        const url = `${this.baseUrl}/api/v1/search?query=${encodeURIComponent(trimmed)}&page=1`;
        const res = await fetchFrom('Seerr', url, { headers, signal: AbortSignal.timeout(8000) });
        if (!res.ok) {
          forget();
          return [];
        }
        const data = (await res.json()) as { results?: SeerrResultDto[] };
        return matchRelatedMovieResults(data.results ?? [], seriesNames);
      } catch {
        forget();
        return [];
      }
    });
  }

  private readCachedDetail(cacheKey: string): TmdbDetailDto | null {
    const cached = this.detailCache.get(cacheKey);
    if (cached && Date.now() - cached.at < 5 * 60_000) {
      this.detailCache.delete(cacheKey);
      this.detailCache.set(cacheKey, cached);
      return cached.data;
    }
    if (cached) this.detailCache.delete(cacheKey);
    return null;
  }

  private storeCachedDetail(cacheKey: string, data: TmdbDetailDto): void {
    if (this.detailCache.has(cacheKey)) {
      this.detailCache.delete(cacheKey);
    } else if (this.detailCache.size >= MAX_DETAIL_CACHE) {
      const oldestKey = this.detailCache.keys().next().value;
      if (oldestKey !== undefined) this.detailCache.delete(oldestKey);
    }
    this.detailCache.set(cacheKey, { at: Date.now(), data });
  }

  async getMediaDetail(mediaType: 'movie' | 'tv', tmdbId: number): Promise<TmdbDetailDto | null> {
    if (!tmdbId || tmdbId <= 0) return null;
    const cacheKey = `${mediaType}:${tmdbId}`;
    const cached = this.readCachedDetail(cacheKey);
    if (cached) return cached;
    const { detailCache } = this;
    const headers = await this.resolveHeaders();
    const fetched = await fetchMediaDetail({ baseUrl: this.baseUrl, headers }, mediaType, tmdbId);
    if (!fetched) return null;
    if (!fetched.hasSeasonFailure && detailCache === this.detailCache) {
      this.storeCachedDetail(cacheKey, fetched.data);
    }
    return fetched.data;
  }

  /** Sonarr numbers seasons like TVDB. With TMDB numbers, another season can be downloaded. */
  async hasSonarrSeasons(): Promise<boolean> {
    const { tv, anime } = await this.getJson<{ tv?: string; anime?: string }>('settings/metadatas');
    return tv === 'tvdb' && anime === 'tvdb';
  }

  async useSonarrSeasons(): Promise<void> {
    const headers = await this.resolveHeaders();
    const res = await fetchFrom('Seerr', `${this.baseUrl}/api/v1/settings/metadatas`, {
      method: 'PUT', headers, body: JSON.stringify({ tv: 'tvdb', anime: 'tvdb' }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`Seerr could not reach TVDB (${res.status})`);
    this.detailCache = new Map();
  }

  private async getJson<T>(path: string): Promise<T> {
    const headers = await this.resolveHeaders();
    const res = await fetchFrom('Seerr', `${this.baseUrl}/api/v1/${path}`, {
      headers,
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new SeerrError(`Seerr has a problem (${res.status})`, res.status);
    return (await res.json()) as T;
  }

  async getOriginalTitle(tmdbId: number): Promise<string | null> {
    return (await this.getJson<{ originalName?: string }>(`tv/${tmdbId}`)).originalName ?? null;
  }

  /** One title the way Discover shows it. */
  async getTitle(mediaType: 'movie' | 'tv', tmdbId: number): Promise<DiscoverMediaDto | null> {
    const raw = await this.getJson<SeerrResultDto & { genres?: { id: number }[] }>(`${mediaType}/${tmdbId}`);
    return mapSeerrItem({ ...raw, mediaType, genreIds: raw.genres?.map((g) => g.id) }, mediaType);
  }

  /** What people who liked a title also liked. */
  async getRecommended(mediaType: 'movie' | 'tv', tmdbId: number): Promise<DiscoverMediaDto[]> {
    return (await this.fetchPage(`/api/v1/${mediaType}/${tmdbId}/recommendations?page=1`, mediaType, 1)).items;
  }

  /** The movies of the series a movie belongs to, with itself. */
  async getSameCollection(tmdbId: number): Promise<DiscoverMediaDto[]> {
    const { collection } = await this.getJson<{ collection?: { id: number } }>(`movie/${tmdbId}`);
    if (!collection) return [];
    const { parts } = await this.getJson<{ parts?: SeerrResultDto[] }>(`collection/${collection.id}`);
    return (parts ?? []).map((part) => mapSeerrItem(part, 'movie')).filter((item): item is DiscoverMediaDto => Boolean(item?.poster));
  }

  /** The videos TMDB has of a title in one language. */
  async getVideos(mediaType: 'movie' | 'tv', tmdbId: number, language = 'en') {
    const raw = await this.getJson<{
      originalTitle?: string; originalName?: string; originalLanguage?: string; relatedVideos?: RelatedVideo[];
    }>(`${mediaType}/${tmdbId}?language=${encodeURIComponent(language)}`);
    return {
      videos: raw.relatedVideos ?? [],
      originalTitle: raw.originalTitle ?? raw.originalName ?? '',
      language: raw.originalLanguage,
    };
  }

  /** Posters or backdrops of a title (main and seasons), and what tells it apart from others. */
  async getArtworkDetail(mediaType: 'movie' | 'tv', tmdbId: number, type: 'Primary' | 'Backdrop') {
    return mapArtworkDetail(await this.getJson<SeerrArtworkRaw>(`${mediaType}/${tmdbId}`), type);
  }

  async getTvdbId(tmdbId: number): Promise<number | null> {
    return (await this.getJson<{ externalIds?: { tvdbId?: number | null } }>(`tv/${tmdbId}`)).externalIds?.tvdbId ?? null;
  }

  /** Folder and quality that are set in Seerr for new series. */
  async getSeriesDefaults(anime: boolean) {
    const server = findDefault(await this.getJson<SeerrArrServer[]>('settings/sonarr'));
    return {
      rootFolderPath: (anime && server.activeAnimeDirectory) || server.activeDirectory,
      qualityProfileId: (anime && server.activeAnimeProfileId) || server.activeProfileId,
      seriesType: anime ? server.animeSeriesType : server.seriesType,
      seasonFolder: server.enableSeasonFolders,
    };
  }

  async getMovieDefaults() {
    const server = findDefault(await this.getJson<SeerrArrServer[]>('settings/radarr'));
    return {
      rootFolderPath: server.activeDirectory,
      qualityProfileId: server.activeProfileId,
      minimumAvailability: server.minimumAvailability,
    };
  }

  async deleteMediaRecordByTmdb(tmdbId: number, mediaType: 'movie' | 'tv'): Promise<void> {
    const headers = await this.resolveHeaders().catch(() => null);
    if (!headers) return;
    await deleteSeerrMediaRecord(this.baseUrl, headers, tmdbId, mediaType);
  }

  ping(): Promise<{ ok: boolean; version?: string }> {
    return pingSeerr(this.baseUrl);
  }

  isInitialized(): Promise<boolean | null> {
    return isSeerrInitialized(this.baseUrl);
  }
}
