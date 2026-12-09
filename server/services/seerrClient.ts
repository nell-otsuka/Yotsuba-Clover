import { CategoryTab } from '../types.js';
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
    runtimeMin: mediaType === 'movie' ? 115 : 24,
    releaseStatus: 'Released',
    studio: anime ? 'Anime' : mediaType === 'movie' ? 'Feature Film' : 'TV Series',
    libraryStatus: 'discover',
    inWatchlist: false,
    cast: [],
  };
}

export class SeerrClient {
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

  async requestMedia(opts: {
    tmdbId: number;
    mediaType: 'movie' | 'tv';
    isAnime: boolean;
    seasons?: number[];
  }): Promise<void> {
    const payload: Record<string, unknown> = {
      mediaType: opts.mediaType,
      mediaId: opts.tmdbId,
      is4k: false,
    };
    if (opts.mediaType === 'tv') {
      payload.seasons = opts.seasons && opts.seasons.length > 0 ? opts.seasons : 'all';
    }
    const res = await fetch(`${this.baseUrl}/api/v1/request`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(payload),
    });
    // 409 means already requested in Seerr — treat as idempotent success
    if (!res.ok && res.status !== 409) {
      const text = await res.text().catch(() => '');
      throw new Error(text.slice(0, 160) || `Seerr request failed (${res.status})`);
    }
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
      const res = await fetch(`${this.baseUrl}/api/v1/status`);
      if (!res.ok) return { ok: false };
      const data = (await res.json()) as { version?: string };
      return { ok: true, version: data.version };
    } catch {
      return { ok: false };
    }
  }
}
