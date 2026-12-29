import { readCardId } from './animeCards.js';
import { mergeCast } from './castList.js';
import type { JellyfinItemDto, WatchThresholds } from './jellyfinClient.js';
import type { MissingEpisode } from './missingEpisodes.js';
import { buildLibraryImageUrl } from './remoteArtwork.js';
import { resolveReleaseStatus } from './seerrClient.js';
import { sumGB } from './seriesSize.js';
import { type RewatchView, titleWatchState } from './watchState.js';
import { type ArtworkMediaType, artworkOwnerOf, type ArtworkStore } from '../store/artworkStore.js';
import {
  type CatalogMediaEntry,
  catalogMediaType,
  type CatalogStore,
} from '../store/catalogStore.js';
import type { TitleFacts } from '../store/titleFactsStore.js';
import type { CastMemberDto, CategoryTab } from '../types.js';
import { TICKS_PER_MINUTE } from '../utils/ticks.js';

const PROVIDER_TAG_RE = /\s*\[(?:tmdb|imdb|tvdb)id-[^\]]+\]\s*/gi;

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
    sizeGB: sumGB([item]),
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
  const owner = artworkOwnerOf(entry);
  const custom = artwork && owner.id > 0 ? artwork.getUrls(owner.kind, owner.id) : null;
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

const VALID_CATEGORIES = new Set<CategoryTab>(['anime', 'movies', 'tv']);
const VALID_FORMATS = new Set<CatalogMediaEntry['format']>([
  'anime-series',
  'anime-movie',
  'movie',
  'tv',
]);

function isCategory(value: unknown): value is CategoryTab {
  return typeof value === 'string' && VALID_CATEGORIES.has(value as CategoryTab);
}

function isCatalogFormat(value: unknown): value is CatalogMediaEntry['format'] {
  return typeof value === 'string' && VALID_FORMATS.has(value as CatalogMediaEntry['format']);
}

function readTrimmedString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function readOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function readNumber(value: unknown): number {
  const num = Number(value ?? 0);
  return Number.isFinite(num) ? num : 0;
}

function readOptionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function readStringList(value: unknown): string[] | undefined {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : undefined;
}

function normalizeCatalogInput(
  body: Partial<CatalogMediaEntry> & Required<Pick<CatalogMediaEntry, 'id' | 'title' | 'category' | 'format'>>
) {
  const isMovie = body.format === 'movie' || body.format === 'anime-movie';
  const releaseDate = readTrimmedString(body.releaseDate).slice(0, 10);
  const poster = readString(body.poster);
  return {
    id: body.id,
    ...(readCardId(body.id) ? { entryId: readCardId(body.id)! } : {}),
    tmdbId: readNumber(body.tmdbId),
    category: body.category,
    format: body.format,
    title: body.title,
    originalTitle: readOptionalString(body.originalTitle),
    year: readString(body.year) || releaseDate.slice(0, 4),
    releaseDate,
    rating: readNumber(body.rating),
    poster,
    backdrop: readString(body.backdrop) || poster,
    overview: readString(body.overview),
    genres: readStringList(body.genres) ?? [],
    runtimeMin: readNumber(body.runtimeMin),
    episodesCount: readOptionalNumber(body.episodesCount),
    seasonsCount: readOptionalNumber(body.seasonsCount),
    releaseStatus: resolveReleaseStatus(
      readOptionalString(body.releaseStatus),
      releaseDate,
      isMovie ? 'movie' : 'tv'
    ),
    studio: readString(body.studio),
    studios: readStringList(body.studios),
  };
}

/** A title for the list in the form it is saved, or null when it is none. */
export function readCatalogInput(body: Partial<CatalogMediaEntry> | undefined) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const id = readTrimmedString(body.id);
  const title = readTrimmedString(body.title);
  if (!id || !title || !isCategory(body.category) || !isCatalogFormat(body.format)) return null;
  return normalizeCatalogInput({ ...body, id, title, category: body.category, format: body.format });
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
  mediaTypeParam: ArtworkMediaType | undefined,
  tmdbId = 0
): void {
  const entries = catalog.list();
  const exact = entries.find(
    (entry) =>
      entry.id === id ||
      (mediaTypeParam !== undefined &&
        entry.tmdbId > 0 &&
        String(entry.tmdbId) === id &&
        catalogMediaType(entry.format) === mediaTypeParam)
  );
  // Saved before the title had cards, and shown as its first one
  const old = readCardId(id)
    ? entries.find((e) => !e.entryId && e.tmdbId === tmdbId && tmdbId > 0 && catalogMediaType(e.format) === mediaTypeParam)
    : undefined;
  const target = exact ?? old;
  const owner = target && artworkOwnerOf(target);
  if (artwork && owner && owner.id > 0) artwork.remove(owner.kind, owner.id);
  catalog.remove(target ? target.id : id, mediaTypeParam);
}
