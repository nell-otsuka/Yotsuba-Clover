import type { CastMemberDto } from '../types.js';
import { fetchFrom } from './arrRequest.js';
import { mergeCast } from './castList.js';
import {
  countReleased,
  normalizeTmdbImage,
  readRating,
  resolveCategoryAndFormat,
  resolveReleaseStatus,
  usualRuntime,
} from './seerrMapper.js';
import { SeerrError, TMDB_GENRES } from './seerrTypes.js';
import type {
  SeerrArtworkRaw,
  SeerrRawDetail,
  SeerrSeasonEpisode,
  TmdbDetailDto,
  TmdbDetailEpisodeDto,
} from './seerrTypes.js';

interface SeerrDetailContext {
  baseUrl: string;
  headers: Record<string, string>;
}

interface SeasonPayload {
  sNum: number;
  episodes: SeerrSeasonEpisode[];
  failed: boolean;
}

function extractStudios(raw: SeerrRawDetail): { studios: string[]; studio?: string } {
  const source = raw.productionCompanies?.length ? raw.productionCompanies : raw.networks || [];
  const names = source.map((c) => c.name?.trim() || '').filter(Boolean);
  const studios = Array.from(new Set(names));
  return { studios, studio: studios[0] || undefined };
}

function mapCast(raw: SeerrRawDetail): CastMemberDto[] {
  return mergeCast(
    (raw.credits?.cast || [])
      .filter((p) => Boolean(p.name))
      .map((p) => ({
        personId: p.id,
        name: p.name!,
        character: p.character || '',
        profile: normalizeTmdbImage(p.profilePath, 'w185') || null,
      }))
  );
}

function resolveInitialRuntime(mediaType: 'movie' | 'tv', raw: SeerrRawDetail): number | undefined {
  if (mediaType === 'movie') return raw.runtime && raw.runtime > 0 ? raw.runtime : undefined;
  return raw.episodeRunTime?.find((n) => n > 0) || undefined;
}

async function fetchSingleSeason(
  context: SeerrDetailContext,
  tmdbId: number,
  sNum: number
): Promise<SeasonPayload> {
  try {
    const sRes = await fetch(`${context.baseUrl}/api/v1/tv/${tmdbId}/season/${sNum}`, {
      headers: context.headers,
      signal: AbortSignal.timeout(8000),
    });
    if (!sRes.ok) {
      // Nothing is counted from specials
      return { sNum, episodes: [], failed: sNum > 0 };
    }
    const sData = (await sRes.json()) as { episodes?: SeerrSeasonEpisode[] };
    return { sNum, episodes: sData.episodes || [], failed: false };
  } catch {
    return { sNum, episodes: [], failed: sNum > 0 };
  }
}

function mapSeasonEpisodes(
  payloads: SeasonPayload[],
  defaultRuntime: number | undefined
): TmdbDetailEpisodeDto[] {
  const episodes: TmdbDetailEpisodeDto[] = [];
  for (const { sNum, episodes: list } of payloads) {
    for (const ep of list) {
      if (!ep.episodeNumber) continue;
      const runtime =
        ep.runtime && ep.runtime > 0 ? ep.runtime : sNum === 0 ? 0 : defaultRuntime || 0;
      episodes.push({
        number: ep.episodeNumber,
        season: ep.seasonNumber ?? sNum,
        title: ep.name || `Episode ${ep.episodeNumber}`,
        overview: ep.overview || '',
        durationMin: runtime,
        airDate: ep.airDate || '',
        still: normalizeTmdbImage(ep.stillPath, 'w500'),
        downloaded: false,
        watched: false,
      });
    }
  }
  return episodes;
}

async function loadTvEpisodes(
  context: SeerrDetailContext,
  tmdbId: number,
  raw: SeerrRawDetail,
  defaultRuntime: number | undefined
): Promise<{ episodes: TmdbDetailEpisodeDto[]; hasSeasonFailure: boolean }> {
  const seasonNums = (raw.seasons || [])
    .map((s) => s.seasonNumber)
    .filter((n) => Number.isFinite(n) && n >= 0)
    .sort((a, b) => a - b);
  if (seasonNums.length === 0) return { episodes: [], hasSeasonFailure: false };

  const payloads = await Promise.all(
    seasonNums.map((sNum) => fetchSingleSeason(context, tmdbId, sNum))
  );
  return {
    episodes: mapSeasonEpisodes(payloads, defaultRuntime),
    hasSeasonFailure: payloads.some((p) => p.failed),
  };
}

function resolveDetailReleaseDate(mediaType: 'movie' | 'tv', raw: SeerrRawDetail): string {
  const preferred = mediaType === 'tv' ? raw.firstAirDate : raw.releaseDate;
  return (preferred ?? raw.firstAirDate ?? raw.releaseDate ?? '').trim().slice(0, 10);
}

function assembleMediaDetail(
  mediaType: 'movie' | 'tv',
  tmdbId: number,
  raw: SeerrRawDetail,
  episodes: TmdbDetailEpisodeDto[],
  hasSeasonFailure: boolean
): TmdbDetailDto {
  const { studios, studio } = extractStudios(raw);
  const regular = episodes.filter((e) => e.season > 0);
  const initialRuntime = resolveInitialRuntime(mediaType, raw);
  const runtimeMin = !initialRuntime && regular.length > 0 ? usualRuntime(regular) : initialRuntime;
  const genreIds = (raw.genres ?? [])
    .map((g) => g.id)
    .filter((id): id is number => typeof id === 'number');
  const { category, format } = resolveCategoryAndFormat(mediaType, {
    genreIds,
    originalLanguage: raw.originalLanguage,
    originCountry: raw.originCountry,
  });
  const releaseDate = resolveDetailReleaseDate(mediaType, raw);

  return {
    tmdbId,
    mediaType,
    title: raw.title || raw.name || 'Untitled',
    originalTitle: raw.originalTitle || raw.originalName,
    category,
    format,
    year: releaseDate.slice(0, 4),
    releaseDate,
    ...readRating(raw),
    overview: raw.overview ?? '',
    poster: normalizeTmdbImage(raw.posterPath, 'w500'),
    backdrop: normalizeTmdbImage(raw.backdropPath, 'w1280'),
    genres: [...new Set((raw.genres ?? []).map((g) => TMDB_GENRES[g.id ?? 0] ?? g.name))],
    language: raw.originalLanguage,
    releaseStatus: resolveReleaseStatus(raw.status, releaseDate, mediaType),
    studio,
    studios: studios.length > 0 ? studios : undefined,
    runtimeMin,
    ...(hasSeasonFailure ? { incomplete: true as const } : countReleased(regular)),
    cast: mapCast(raw),
    seasons: raw.seasons?.map((season) => ({
      number: season.seasonNumber,
      poster: normalizeTmdbImage(season.posterPath, 'w500'),
      overview: season.overview ?? '',
    })),
    episodes,
  };
}

export async function fetchMediaDetail(
  context: SeerrDetailContext,
  mediaType: 'movie' | 'tv',
  tmdbId: number
): Promise<{ data: TmdbDetailDto; hasSeasonFailure: boolean } | null> {
  const res = await fetchFrom('Seerr', `${context.baseUrl}/api/v1/${mediaType}/${tmdbId}`, {
    headers: context.headers,
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new SeerrError(`Seerr has a problem (${res.status})`, res.status);

  const raw = (await res.json()) as SeerrRawDetail;
  const initialRuntime = resolveInitialRuntime(mediaType, raw);
  const { episodes, hasSeasonFailure } =
    mediaType === 'tv'
      ? await loadTvEpisodes(context, tmdbId, raw, initialRuntime)
      : { episodes: [], hasSeasonFailure: false };

  return {
    data: assembleMediaDetail(mediaType, tmdbId, raw, episodes, hasSeasonFailure),
    hasSeasonFailure,
  };
}

export function mapArtworkDetail(raw: SeerrArtworkRaw, type: 'Primary' | 'Backdrop') {
  const seasonPosters = (raw.seasons ?? [])
    .filter((season) => (season.seasonNumber ?? 0) > 0)
    .map((season) => season.posterPath);
  const paths = type === 'Backdrop' ? [raw.backdropPath] : [raw.posterPath, ...seasonPosters];
  const { imdbId, tvdbId } = raw.externalIds ?? {};

  return {
    originalTitle: raw.originalTitle || raw.originalName || '',
    year: Number((raw.releaseDate || raw.firstAirDate || '').slice(0, 4)) || undefined,
    ids: {
      ...(imdbId ? { Imdb: imdbId } : {}),
      ...(tvdbId ? { Tvdb: String(tvdbId) } : {}),
    } as Record<string, string>,
    images: [...new Set(paths)]
      .filter((path) => Boolean(path))
      .map((path) => ({
        url: normalizeTmdbImage(path, 'original'),
        thumbnailUrl: normalizeTmdbImage(path, type === 'Backdrop' ? 'w780' : 'w500'),
        provider: 'TheMovieDb',
        width: 0,
        height: 0,
        rating: 0,
      })),
  };
}

export async function deleteSeerrMediaRecord(
  baseUrl: string,
  headers: Record<string, string>,
  tmdbId: number,
  mediaType: 'movie' | 'tv'
): Promise<void> {
  try {
    const res = await fetch(`${baseUrl}/api/v1/${mediaType}/${tmdbId}`, {
      headers,
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return;
    const detail = (await res.json()) as { mediaInfo?: { id?: number } };
    if (!detail.mediaInfo?.id) return;
    const delRes = await fetch(`${baseUrl}/api/v1/media/${detail.mediaInfo.id}`, {
      method: 'DELETE',
      headers,
      signal: AbortSignal.timeout(8_000),
    });
    if (!delRes.ok && delRes.status !== 404) {
      console.warn(
        `[seerr] deleteMediaRecordByTmdb(${mediaType}:${tmdbId}) failed (${delRes.status})`
      );
    }
  } catch {
    // Best-effort cleanup
  }
}

export async function pingSeerr(baseUrl: string): Promise<{ ok: boolean; version?: string }> {
  try {
    const res = await fetch(`${baseUrl}/api/v1/status`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return { ok: false };
    const data = (await res.json()) as { version?: string };
    return { ok: true, version: data.version };
  } catch {
    return { ok: false };
  }
}

export async function isSeerrInitialized(baseUrl: string): Promise<boolean | null> {
  try {
    const res = await fetch(`${baseUrl}/api/v1/settings/public`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { initialized?: boolean };
    return typeof data.initialized === 'boolean' ? data.initialized : null;
  } catch {
    return null;
  }
}
