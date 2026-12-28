import { mergeCast } from './castList.js';
import type { JellyfinItemDto, WatchThresholds } from './jellyfinClient.js';
import type { MissingEpisode } from './missingEpisodes.js';
import { buildLibraryImageUrl } from './remoteArtwork.js';
import { resolveReleaseStatus } from './seerrClient.js';
import { type RewatchView, titleWatchState } from './watchState.js';
import type { ArtworkMediaType, ArtworkStore } from '../store/artworkStore.js';
import {
  type CatalogMediaEntry,
  catalogMediaType,
  type CatalogStore,
} from '../store/catalogStore.js';
import type { TitleFacts } from '../store/titleFactsStore.js';
import type { CastMemberDto, CategoryTab } from '../types.js';

const PROVIDER_TAG_RE = /\s*\[(?:tmdb|imdb|tvdb)id-[^\]]+\]\s*/gi;
export const TICKS_PER_MINUTE = 600_000_000;

/**
 * Strips Radarr/Sonarr folder provider tags (e.g. "Title (2024) [tmdbid-12345]")
 * that Jellyfin briefly exposes as item.Name before TMDB metadata finishes scanning.
 */
export function cleanJellyfinTitle(name: string): string {
  if (!PROVIDER_TAG_RE.test(name)) return name;
  PROVIDER_TAG_RE.lastIndex = 0;
  const withoutTag = name.replace(PROVIDER_TAG_RE, ' ').trim();
  const withoutFolderYear = withoutTag.replace(/\s*\(\d{4}\)$/, '').trim();
  return withoutFolderYear || withoutTag || name;
}

function resolveItemFormat(isAnime: boolean, isMovie: boolean): CatalogMediaEntry['format'] {
  if (isAnime) return isMovie ? 'anime-movie' : 'anime-series';
  return isMovie ? 'movie' : 'tv';
}

function resolveItemCategory(isAnime: boolean, isMovie: boolean): CategoryTab {
  if (isAnime) return 'anime';
  return isMovie ? 'movies' : 'tv';
}

function resolveRuntimeMin(ticks?: number): number {
  return ticks ? Math.max(1, Math.round(ticks / TICKS_PER_MINUTE)) : 0;
}

function resolveYear(item: JellyfinItemDto, releaseDate: string): string {
  return String(item.ProductionYear || releaseDate.slice(0, 4) || '');
}

function resolveRating(rating?: number): number {
  return Number((rating || 0).toFixed(1));
}

function mapItemCast(item: JellyfinItemDto): CastMemberDto[] {
  return mergeCast(
    (item.People || [])
      .filter((p) => p.Type === 'Actor' || !p.Type)
      .map((p) => ({
        personId: p.Id,
        name: p.Name,
        character: p.Role || '',
        profile:
          p.Id && p.PrimaryImageTag
            ? buildLibraryImageUrl(p.Id, 'Primary', 200, p.PrimaryImageTag)
            : null,
      }))
  );
}

function mapItemStudios(item: JellyfinItemDto): string[] {
  return Array.from(
    new Set((item.Studios || []).map((s) => s.Name?.trim() || '').filter(Boolean))
  );
}

function resolveItemPosterAndBackdrop(item: JellyfinItemDto): { poster: string; backdrop: string } {
  const primaryTag = item.ImageTags?.Primary;
  const backdropTag = item.BackdropImageTags?.[0];
  const poster = primaryTag ? buildLibraryImageUrl(item.Id, 'Primary', 500, primaryTag) : '';
  const backdrop = backdropTag
    ? buildLibraryImageUrl(item.Id, 'Backdrop', 1280, backdropTag)
    : poster;
  return { poster, backdrop };
}

function resolveMovieSizeGB(item: JellyfinItemDto): number | undefined {
  const size = item.MediaSources?.[0]?.Size;
  return size ? Number((size / 1024 ** 3).toFixed(1)) : undefined;
}

export function mapJellyfinItem(
  item: JellyfinItemDto,
  isAnime: boolean,
  episodesBySeries: Map<string, JellyfinItemDto[]>,
  watchThresholds?: WatchThresholds,
  rewatch?: RewatchView,
  missing?: MissingEpisode[]
) {
  const isMovie = item.Type === 'Movie';
  const releaseDate = item.PremiereDate?.slice(0, 10) || '';
  const studios = mapItemStudios(item);
  const watchState = titleWatchState(
    item,
    episodesBySeries.get(item.Id) || [],
    watchThresholds,
    rewatch,
    missing
  );

  return {
    id: `jf-${item.Id}`,
    jellyfinId: item.Id,
    tmdbId: Number(item.ProviderIds?.Tmdb || 0),
    category: resolveItemCategory(isAnime, isMovie),
    format: resolveItemFormat(isAnime, isMovie),
    title: cleanJellyfinTitle(item.Name),
    originalTitle: item.OriginalTitle,
    year: resolveYear(item, releaseDate),
    releaseDate,
    addedAt: item.DateCreated || '',
    rating: resolveRating(item.CommunityRating),
    ...resolveItemPosterAndBackdrop(item),
    overview: item.Overview || '',
    genres: item.Genres || [],
    runtimeMin: resolveRuntimeMin(item.RunTimeTicks),
    installedEpisodes: isMovie ? undefined : item.RecursiveItemCount,
    releaseStatus: resolveReleaseStatus(item.Status, releaseDate, isMovie ? 'movie' : 'tv'),
    studio: studios[0] || '',
    studios: studios.length > 0 ? studios : undefined,
    libraryStatus: 'ready' as const,
    inWatchlist: true,
    sizeGB: resolveMovieSizeGB(item),
    ...watchState,
    cast: mapItemCast(item),
  };
}

/** Puts the facts of the whole title on a list item, so every view shows the same ones. */
export function withFacts<T extends { runtimeMin: number; year: string; genres: string[] }>(
  item: T,
  facts: TitleFacts | undefined
): T & Partial<TitleFacts> {
  if (!facts) return item;
  const { refreshedAt: _, latestSeason: __, episodes: ___, ...known } = facts;
  const shown = Object.fromEntries(Object.entries(known).filter(([, value]) => value !== undefined));
  return {
    ...item,
    ...shown,
    runtimeMin: item.runtimeMin || facts.runtimeMin || 0,
    year: facts.releaseDate?.slice(0, 4) || item.year,
    genres: facts.genres?.length ? facts.genres : item.genres,
  };
}

export function mapCatalogEntry(entry: CatalogMediaEntry, artwork?: ArtworkStore) {
  const mediaType: ArtworkMediaType =
    entry.format === 'movie' || entry.format === 'anime-movie' ? 'movie' : 'tv';
  const custom = artwork && entry.tmdbId > 0 ? artwork.getUrls(mediaType, entry.tmdbId) : null;
  return {
    ...entry,
    poster: custom?.poster || entry.poster,
    backdrop: custom?.backdrop || entry.backdrop || custom?.poster || entry.poster,
    ...(custom && custom.artworkBytes > 0 ? { artworkBytes: custom.artworkBytes } : {}),
    libraryStatus: 'saved' as const,
    inWatchlist: true,
    cast: [],
  };
}

function normalizeCatalogInput(
  body: Partial<CatalogMediaEntry> & Required<Pick<CatalogMediaEntry, 'id' | 'title' | 'category' | 'format'>>
) {
  const isMovie = body.format === 'movie' || body.format === 'anime-movie';
  const releaseDate = (body.releaseDate || '').trim().slice(0, 10);
  const poster = body.poster ?? '';
  return {
    id: body.id,
    tmdbId: Number(body.tmdbId || 0),
    category: body.category,
    format: body.format,
    title: body.title,
    originalTitle: body.originalTitle,
    year: body.year || releaseDate.slice(0, 4),
    releaseDate,
    rating: Number(body.rating || 0),
    poster,
    backdrop: body.backdrop || poster,
    overview: body.overview ?? '',
    genres: Array.isArray(body.genres) ? body.genres : [],
    runtimeMin: Number(body.runtimeMin || 0),
    episodesCount: body.episodesCount,
    seasonsCount: body.seasonsCount,
    releaseStatus: resolveReleaseStatus(body.releaseStatus, releaseDate, isMovie ? 'movie' : 'tv'),
    studio: body.studio ?? '',
    studios: Array.isArray(body.studios) ? body.studios : undefined,
  };
}

/** A title for the list in the form it is saved, or null when it is none. */
export function readCatalogInput(body: Partial<CatalogMediaEntry> | undefined) {
  if (!body?.id || !body.title || !body.category || !body.format) return null;
  const { id, title, category, format } = body;
  return normalizeCatalogInput({ ...body, id, title, category, format });
}

/** Validates and upserts a Not Installed entry into the shared catalog. */
export function upsertCatalogEntry(
  catalog: CatalogStore,
  artwork: ArtworkStore | undefined,
  body: Partial<CatalogMediaEntry>
) {
  const entry = readCatalogInput(body);
  return entry && mapCatalogEntry(catalog.upsert(entry), artwork);
}

/** Removes a Not Installed entry and its stored custom artwork if present. */
export function removeCatalogEntry(
  catalog: CatalogStore,
  artwork: ArtworkStore | undefined,
  id: string,
  mediaTypeParam: ArtworkMediaType | undefined
): void {
  const target = catalog.list().find(
    (entry) =>
      entry.id === id ||
      (mediaTypeParam !== undefined &&
        entry.tmdbId > 0 &&
        String(entry.tmdbId) === id &&
        catalogMediaType(entry.format) === mediaTypeParam)
  );
  if (artwork && target && target.tmdbId > 0) {
    artwork.remove(catalogMediaType(target.format), target.tmdbId);
  }
  catalog.remove(target ? target.id : id, mediaTypeParam);
}
