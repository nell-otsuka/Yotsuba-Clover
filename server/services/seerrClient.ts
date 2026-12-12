import { CastMemberDto, CategoryTab } from '../types.js';
import { ServiceKeyLoader } from './serviceKeyLoader.js';

const TMDB_GENRES: Record<number, string> = {
  12: 'Adventure',
  14: 'Fantasy',
  16: 'Animation',
  18: 'Drama',
  27: 'Horror',
  28: 'Action',
  35: 'Comedy',
  36: 'History',
  53: 'Thriller',
  80: 'Crime',
  878: 'Sci-Fi',
  9648: 'Mystery',
  10402: 'Music',
  10749: 'Romance',
  10751: 'Family',
  10759: 'Action & Adventure',
  10765: 'Sci-Fi & Fantasy',
};

interface SeerrResultDto {
  id: number;
  mediaType?: 'movie' | 'tv' | 'person';
  title?: string;
  name?: string;
  originalTitle?: string;
  originalName?: string;
  originalLanguage?: string;
  originCountry?: string[];
  releaseDate?: string;
  firstAirDate?: string;
  voteAverage?: number;
  posterPath?: string | null;
  backdropPath?: string | null;
  overview?: string;
  genreIds?: number[];
  mediaInfo?: {
    id?: number;
    status?: number;
    tmdbId?: number;
  };
}

export interface TmdbDetailEpisodeDto {
  number: number;
  season: number;
  title: string;
  overview: string;
  durationMin: number;
  airDate: string;
  still: string;
  downloaded: false;
  watched: false;
}

export interface TmdbDetailDto {
  tmdbId: number;
  mediaType: 'movie' | 'tv';
  title: string;
  category: CategoryTab;
  format: 'anime-series' | 'anime-movie' | 'movie' | 'tv';
  year: string;
  rating: number;
  overview: string;
  poster: string;
  backdrop: string;
  genres: string[];
  releaseStatus: string;
  studio?: string;
  runtimeMin?: number;
  seasonsCount?: number;
  episodesCount?: number;
  cast: CastMemberDto[];
  episodes: TmdbDetailEpisodeDto[];
}

function normalizeTmdbImage(raw: string | null | undefined, size: 'w185' | 'w500' | 'w1280'): string {
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) {
    return raw.replace(/\/t\/p\/original\/+/i, `/t/p/${size}/`);
  }
  const clean = raw.startsWith('/') ? raw : `/${raw}`;
  return `https://image.tmdb.org/t/p/${size}${clean}`;
}

function formatTmdbStatus(raw?: string): string {
  const s = (raw || '').trim();
  if (!s) return 'Released';
  if (/returning series|in production/i.test(s)) return 'Airing';
  if (/ended/i.test(s)) return 'Completed';
  return s;
}

export interface DiscoverMediaDto {
  id: string;
  tmdbId: number;
  category: CategoryTab;
  format: 'anime-series' | 'anime-movie' | 'movie' | 'tv';
  title: string;
  originalTitle?: string;
  year: string;
  rating: number;
  poster: string;
  backdrop: string;
  overview: string;
  genres: string[];
  runtimeMin: number;
  releaseStatus: string;
  studio: string;
  libraryStatus: 'discover';
  inWatchlist: false;
  cast: [];
}

export function isSeerrItemAnime(item: {
  genreIds?: number[];
  originalLanguage?: string;
  originCountry?: string[];
}): boolean {
  const isAnimation = Boolean(item.genreIds?.includes(16));
  const isJapanese =
    item.originalLanguage === 'ja' || Boolean(item.originCountry?.includes('JP'));
  return isAnimation && isJapanese;
}

function mapSeerrItem(
  raw: SeerrResultDto,
  fallbackType: 'movie' | 'tv'
): DiscoverMediaDto | null {
  if (raw.mediaType === 'person') return null;
  const mediaType = raw.mediaType || fallbackType;
  const anime = isSeerrItemAnime(raw);
  const category: CategoryTab = anime ? 'anime' : mediaType === 'movie' ? 'movies' : 'tv';
  const format = anime
    ? mediaType === 'movie'
      ? 'anime-movie'
      : 'anime-series'
    : mediaType === 'movie'
    ? 'movie'
    : 'tv';

  const title = raw.title || raw.name || 'Untitled';
  const year = (raw.releaseDate || raw.firstAirDate || '').slice(0, 4);
  const poster = raw.posterPath
    ? `https://image.tmdb.org/t/p/w500${raw.posterPath}`
    : '';
  const backdrop = raw.backdropPath
    ? `https://image.tmdb.org/t/p/w1280${raw.backdropPath}`
    : poster;

  const genres = (raw.genreIds || [])
    .map((id) => TMDB_GENRES[id])
    .filter((g): g is string => Boolean(g));

  return {
    id: `tmdb-${mediaType}-${raw.id}`,
    tmdbId: raw.id,
    category,
    format,
    title,
    originalTitle: raw.originalTitle || raw.originalName,
    year,
    rating: Number((raw.voteAverage || 0).toFixed(1)),
    poster,
    backdrop,
    overview: raw.overview || 'No synopsis available.',
    genres: genres.length > 0 ? genres : [anime ? 'Anime' : 'General'],
    runtimeMin: 0,
    releaseStatus: 'Released',
    studio: anime ? 'Anime' : mediaType === 'movie' ? 'Feature Film' : 'TV Series',
    libraryStatus: 'discover',
    inWatchlist: false,
    cast: [],
  };
}

interface SeerrArrServer {
  isDefault: boolean;
  is4k: boolean;
  activeDirectory: string;
  activeProfileId: number;
  activeAnimeDirectory?: string;
  activeAnimeProfileId?: number;
  seriesType?: string;
  animeSeriesType?: string;
  enableSeasonFolders?: boolean;
  minimumAvailability?: string;
}

function findDefault(servers: SeerrArrServer[]): SeerrArrServer {
  const server = servers.find((s) => s.isDefault && !s.is4k) ?? servers.find((s) => !s.is4k);
  if (!server) throw new Error('Seerr is not connected to this service');
  return server;
}

export class SeerrClient {
  private readonly detailCache = new Map<string, { at: number; data: TmdbDetailDto }>();

  constructor(
    private readonly baseUrl: string,
    private readonly keyLoader: ServiceKeyLoader
  ) {}

  private headers() {
    const { seerr } = this.keyLoader.getKeys();
    return {
      'Content-Type': 'application/json',
      'X-Api-Key': seerr,
    };
  }

  private async fetchList(endpoint: string, fallbackType: 'movie' | 'tv') {
    const res = await fetch(`${this.baseUrl}${endpoint}`, { headers: this.headers() });
    if (!res.ok) throw new Error(`Seerr error (${res.status})`);
    const data = (await res.json()) as { results?: SeerrResultDto[] };
    return (data.results || [])
      .map((r) => mapSeerrItem(r, fallbackType))
      .filter((x): x is DiscoverMediaDto => Boolean(x && x.poster));
  }

  async discover(
    tab: 'all' | 'anime' | 'movies' | 'tv',
    page = 1
  ): Promise<DiscoverMediaDto[]> {
    if (tab === 'movies') {
      return this.fetchList(`/api/v1/discover/movies?page=${page}`, 'movie');
    }
    if (tab === 'tv') {
      return this.fetchList(`/api/v1/discover/tv?page=${page}`, 'tv');
    }
    if (tab === 'anime') {
      const [tvAnime, movieAnime] = await Promise.all([
        this.fetchList(`/api/v1/discover/tv?page=${page}&genre=16&language=ja`, 'tv').catch(
          () => []
        ),
        this.fetchList(`/api/v1/discover/movies?page=${page}&genre=16&language=ja`, 'movie').catch(
          () => []
        ),
      ]);
      return [...tvAnime, ...movieAnime].slice(0, 24);
    }
    return this.fetchList(`/api/v1/discover/trending?page=${page}`, 'movie');
  }

  async search(query: string, page = 1): Promise<DiscoverMediaDto[]> {
    const q = encodeURIComponent(query.trim());
    return this.fetchList(`/api/v1/search?query=${q}&page=${page}`, 'movie');
  }

  async getMediaDetail(mediaType: 'movie' | 'tv', tmdbId: number): Promise<TmdbDetailDto | null> {
    if (!tmdbId || tmdbId <= 0) return null;
    const cacheKey = `${mediaType}:${tmdbId}`;
    const cached = this.detailCache.get(cacheKey);
    if (cached && Date.now() - cached.at < 5 * 60_000) {
      return cached.data;
    }

    const res = await fetch(`${this.baseUrl}/api/v1/${mediaType}/${tmdbId}`, {
      headers: this.headers(),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;

    const raw = (await res.json()) as {
      title?: string;
      name?: string;
      originalLanguage?: string;
      originCountry?: string[];
      status?: string;
      firstAirDate?: string;
      releaseDate?: string;
      voteAverage?: number;
      overview?: string;
      posterPath?: string | null;
      backdropPath?: string | null;
      genres?: { id?: number; name: string }[];
      runtime?: number;
      episodeRunTime?: number[];
      numberOfSeasons?: number;
      numberOfEpisodes?: number;
      productionCompanies?: { name?: string }[];
      networks?: { name?: string }[];
      credits?: {
        cast?: { name?: string; character?: string; profilePath?: string | null }[];
      };
      seasons?: { seasonNumber: number; episodeCount?: number }[];
    };

    const studio =
      raw.productionCompanies?.find((c) => c.name)?.name ||
      raw.networks?.find((n) => n.name)?.name ||
      undefined;

    const cast: CastMemberDto[] = (raw.credits?.cast || [])
      .filter((p) => Boolean(p.name))
      .slice(0, 12)
      .map((p) => ({
        name: p.name!,
        character: p.character || '',
        profile: normalizeTmdbImage(p.profilePath, 'w185') || null,
      }));

    let defaultRuntime =
      mediaType === 'movie'
        ? raw.runtime && raw.runtime > 0
          ? raw.runtime
          : undefined
        : raw.episodeRunTime?.find((n) => n > 0) || undefined;

    const episodes: TmdbDetailEpisodeDto[] = [];
    let seasonsCount = mediaType === 'tv' ? raw.numberOfSeasons || 1 : undefined;

    if (mediaType === 'tv') {
      const seasonNums = (raw.seasons || [])
        .map((s) => s.seasonNumber)
        .filter((n) => Number.isFinite(n) && n > 0)
        .sort((a, b) => a - b);

      if (seasonNums.length > 0) {
        seasonsCount = Math.max(seasonsCount || 1, seasonNums.length);
        const seasonPayloads = await Promise.all(
          seasonNums.map(async (sNum) => {
            try {
              const sRes = await fetch(
                `${this.baseUrl}/api/v1/tv/${tmdbId}/season/${sNum}`,
                { headers: this.headers(), signal: AbortSignal.timeout(8000) }
              );
              if (!sRes.ok) return [];
              const sData = (await sRes.json()) as {
                episodes?: {
                  episodeNumber?: number;
                  seasonNumber?: number;
                  name?: string;
                  overview?: string;
                  runtime?: number | null;
                  airDate?: string | null;
                  stillPath?: string | null;
                }[];
              };
              return sData.episodes || [];
            } catch {
              return [];
            }
          })
        );

        for (const list of seasonPayloads) {
          for (const ep of list) {
            if (!ep.episodeNumber) continue;
            episodes.push({
              number: ep.episodeNumber,
              season: ep.seasonNumber || 1,
              title: ep.name || `Episode ${ep.episodeNumber}`,
              overview: ep.overview || '',
              durationMin: ep.runtime && ep.runtime > 0 ? ep.runtime : defaultRuntime || 0,
              airDate: ep.airDate || '',
              still: normalizeTmdbImage(ep.stillPath, 'w500'),
              downloaded: false,
              watched: false,
            });
          }
        }
      }
    }

    if (!defaultRuntime && episodes.length > 0) {
      defaultRuntime = episodes.find((ep) => ep.durationMin > 0)?.durationMin;
    }

    const genreIds = (raw.genres ?? [])
      .map((g) => g.id)
      .filter((id): id is number => typeof id === 'number');
    const anime = isSeerrItemAnime({
      genreIds,
      originalLanguage: raw.originalLanguage,
      originCountry: raw.originCountry,
    });
    const category: CategoryTab = anime ? 'anime' : mediaType === 'movie' ? 'movies' : 'tv';
    const format: TmdbDetailDto['format'] = anime
      ? mediaType === 'movie'
        ? 'anime-movie'
        : 'anime-series'
      : mediaType === 'movie'
      ? 'movie'
      : 'tv';

    const result: TmdbDetailDto = {
      tmdbId,
      mediaType,
      title: raw.title || raw.name || 'Untitled',
      category,
      format,
      year: (raw.firstAirDate ?? raw.releaseDate ?? '').slice(0, 4),
      rating: Number((raw.voteAverage ?? 0).toFixed(1)),
      overview: raw.overview ?? '',
      poster: normalizeTmdbImage(raw.posterPath, 'w500'),
      backdrop: normalizeTmdbImage(raw.backdropPath, 'w1280'),
      genres: (raw.genres ?? []).map((g) => g.name),
      releaseStatus: formatTmdbStatus(raw.status),
      studio,
      runtimeMin: defaultRuntime,
      seasonsCount,
      episodesCount:
        mediaType === 'tv'
          ? episodes.length > 0
            ? episodes.length
            : raw.numberOfEpisodes || undefined
          : undefined,
      cast,
      episodes,
    };

    this.detailCache.set(cacheKey, { at: Date.now(), data: result });
    return result;
  }

  /** Sonarr numbers seasons like TVDB. With TMDB numbers, another season can be downloaded. */
  async hasSonarrSeasons(): Promise<boolean> {
    const res = await fetch(`${this.baseUrl}/api/v1/settings/metadatas`, {
      headers: this.headers(),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`Seerr error (${res.status})`);
    const { tv, anime } = (await res.json()) as { tv?: string; anime?: string };
    return tv === 'tvdb' && anime === 'tvdb';
  }

  async useSonarrSeasons(): Promise<void> {
    const res = await fetch(`${this.baseUrl}/api/v1/settings/metadatas`, {
      method: 'PUT',
      headers: this.headers(),
      body: JSON.stringify({ tv: 'tvdb', anime: 'tvdb' }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`Seerr could not reach TVDB (${res.status})`);
    this.detailCache.clear();
  }

  private async getJson<T>(path: string): Promise<T> {
    const res = await fetch(`${this.baseUrl}/api/v1/${path}`, {
      headers: this.headers(),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`Seerr error (${res.status})`);
    return (await res.json()) as T;
  }

  async getOriginalTitle(tmdbId: number): Promise<string | null> {
    const detail = await this.getJson<{ originalName?: string }>(`tv/${tmdbId}`);
    return detail.originalName ?? null;
  }

  async getTvdbId(tmdbId: number): Promise<number | null> {
    const detail = await this.getJson<{ externalIds?: { tvdbId?: number | null } }>(`tv/${tmdbId}`);
    return detail.externalIds?.tvdbId ?? null;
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
    try {
      const res = await fetch(`${this.baseUrl}/api/v1/${mediaType}/${tmdbId}`, {
        headers: this.headers(),
      });
      if (!res.ok) return;
      const detail = (await res.json()) as { mediaInfo?: { id?: number } };
      if (detail.mediaInfo?.id) {
        await fetch(`${this.baseUrl}/api/v1/media/${detail.mediaInfo.id}`, {
          method: 'DELETE',
          headers: this.headers(),
        });
      }
    } catch {
      // Best-effort cleanup
    }
  }

  async ping(): Promise<{ ok: boolean; version?: string }> {
    try {
      const res = await fetch(`${this.baseUrl}/api/v1/status`, {
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return { ok: false };
      const data = (await res.json()) as { version?: string };
      return { ok: true, version: data.version };
    } catch {
      return { ok: false };
    }
  }
}
