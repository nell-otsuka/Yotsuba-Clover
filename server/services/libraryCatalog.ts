import type { AniListHistory } from './anilistHistory.js';
import type { AnimeLibrary, SeriesOf } from './animeLibrary.js';
import {
  type JellyfinClient,
  type JellyfinItemDto,
  resolveWatchThresholds,
  type WatchThresholds,
} from './jellyfinClient.js';
import { findJoined, withJoined } from './joinedSeasons.js';
import {
  mapCatalogEntry,
  mapJellyfinItem,
  withFacts,
} from './libraryItemMapper.js';
import { loadLibraries, type LoadedLibrary } from './libraryLoader.js';
import type { LibraryUse } from './mediaLibraries.js';
import type { MissingEpisodes } from './missingEpisodes.js';
import type { Rewatches } from './rewatches.js';
import { type SeerrClient, usualRuntime } from './seerrClient.js';
import { sumGB } from './seriesSize.js';
import type { ServiceKeyLoader } from './serviceKeyLoader.js';
import {
  classifySpecials,
  hasStandaloneSpecials,
  type SpecialMovieHint,
} from './specialsClassifier.js';
import type { RewatchView } from './watchState.js';
import type { AddedDateEntry, AddedDateMediaType, AddedDateStore } from '../store/addedDateStore.js';
import { type AnimeGenreStore, withAnimeGenres } from '../store/animeGenreStore.js';
import type { ArtworkMediaType, ArtworkStore } from '../store/artworkStore.js';
import {
  type CatalogMediaEntry,
  catalogMediaType,
  type CatalogStore,
  tmdbMediaKey,
} from '../store/catalogStore.js';
import {
  findNewSeason,
  findUpcoming,
  type TitleFactsStore,
} from '../store/titleFactsStore.js';
import type { UserProfileStore } from '../store/userProfileStore.js';
import type { CategoryTab } from '../types.js';
import { mapLimit } from '../utils/mapLimit.js';
import { sleep } from '../utils/sleep.js';
import { TICKS_PER_MINUTE } from '../utils/ticks.js';

const FACTS_WAIT_MS = 1500;
const PARALLEL_SEARCHES = 3;
const CATALOG_PRUNE_GRACE_MS = 5 * 60_000;

export interface LibraryCatalogDeps {
  jellyfin: JellyfinClient;
  catalog: CatalogStore;
  artwork?: ArtworkStore;
  addedDates?: AddedDateStore;
  facts?: TitleFactsStore;
  history?: AniListHistory;
  rewatches?: Rewatches;
  profiles?: Pick<UserProfileStore, 'getLeftTitles'>;
  missing?: MissingEpisodes;
  genres?: AnimeGenreStore;
  anime?: AnimeLibrary;
  seerr?: Pick<SeerrClient, 'isOn' | 'findRelatedMovies'>;
  keyLoader?: ServiceKeyLoader;
  getLibraryUses?: () => Record<string, LibraryUse>;
  isReplacementActive?: (mediaType: AddedDateMediaType, tmdbId: number) => boolean;
}

export interface LibrarySession {
  userId: string;
  jellyfinToken: string;
  isAdmin: boolean;
}

/** Creates a background syncer that restores preserved DateCreated timestamps in Jellyfin. */
export function createAddedDateSyncer(
  deps: Pick<LibraryCatalogDeps, 'addedDates' | 'jellyfin' | 'keyLoader' | 'isReplacementActive'>
) {
  const inFlight = new Set<string>();
  return (
    jellyfinId: string,
    mediaType: AddedDateMediaType,
    tmdbId: number,
    entry: AddedDateEntry
  ): void => {
    if (!deps.addedDates || !jellyfinId || tmdbId <= 0) return;
    if (entry.sourceJellyfinId && jellyfinId === entry.sourceJellyfinId) return;
    if (deps.isReplacementActive?.(mediaType, tmdbId)) return;
    const apiKey = deps.keyLoader?.getKeys().jellyfin || '';
    if (!apiKey) return;
    const syncKey = `${mediaType}:${tmdbId}:${jellyfinId}`;
    if (inFlight.has(syncKey)) return;
    inFlight.add(syncKey);
    void deps.jellyfin
      .setItemDateCreated(apiKey, jellyfinId, entry.addedAt)
      .then((ok) => {
        if (!ok) return;
        const current = deps.addedDates!.getEntry(mediaType, tmdbId);
        if (
          current &&
          (!current.sourceJellyfinId || current.sourceJellyfinId !== jellyfinId) &&
          !deps.isReplacementActive?.(mediaType, tmdbId)
        ) {
          deps.addedDates!.remove(mediaType, tmdbId);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        inFlight.delete(syncKey);
      });
  };
}

interface InstalledItemContext {
  deps: LibraryCatalogDeps;
  session: LibrarySession;
  watchThresholds: WatchThresholds;
  catalogByTmdb: Map<string, CatalogMediaEntry>;
  running: Map<string, RewatchView> | undefined;
  syncAddedDate: ReturnType<typeof createAddedDateSyncer>;
  syncCustomArtwork: (
    token: string,
    jellyfinId: string,
    mediaType: ArtworkMediaType,
    tmdbId: number
  ) => void;
  seasonsByItem: Map<string, Set<number>>;
  installedSpecialSeries: Map<string, { series: JellyfinItemDto; episodes: JellyfinItemDto[] }>;
  installedTmdbKeys: Set<string>;
  /** What every installed anime series has, by the id of its item. */
  animeSeries: Map<string, SeriesOf>;
}

function buildCatalogIndex(allCatalog: CatalogMediaEntry[]): Map<string, CatalogMediaEntry> {
  const index = new Map<string, CatalogMediaEntry>();
  for (const entry of allCatalog) {
    if (entry.tmdbId > 0) {
      index.set(tmdbMediaKey(catalogMediaType(entry.format), entry.tmdbId), entry);
    }
  }
  return index;
}

function applyArtworkAndAddedDate(
  ctx: InstalledItemContext,
  item: ReturnType<typeof mapJellyfinItem>,
  mediaType: ArtworkMediaType
): void {
  if (item.tmdbId <= 0) return;
  const preservedEntry = ctx.deps.addedDates?.getEntry(mediaType, item.tmdbId);
  if (preservedEntry) {
    item.addedAt = preservedEntry.addedAt;
    if (item.jellyfinId) ctx.syncAddedDate(item.jellyfinId, mediaType, item.tmdbId, preservedEntry);
  }
  if (!item.poster) {
    const saved = ctx.catalogByTmdb.get(tmdbMediaKey(mediaType, item.tmdbId));
    if (saved?.poster) {
      item.poster = saved.poster;
      if (!item.backdrop) item.backdrop = saved.backdrop || saved.poster;
    }
  }
  if (!ctx.deps.artwork) return;
  const custom = ctx.deps.artwork.getUrls(mediaType, item.tmdbId);
  if (custom.poster) item.poster = custom.poster;
  if (custom.backdrop) item.backdrop = custom.backdrop;
  if (custom.artworkBytes > 0) {
    (item as { artworkBytes?: number }).artworkBytes = custom.artworkBytes;
    if (ctx.session.isAdmin) {
      ctx.syncCustomArtwork(ctx.session.jellyfinToken, item.jellyfinId, mediaType, item.tmdbId);
    }
  }
}

function mapInstalledEntry(
  ctx: InstalledItemContext,
  lib: LoadedLibrary,
  jfItem: JellyfinItemDto
) {
  const own = lib.episodesBySeries.get(jfItem.Id) ?? [];
  const item = mapJellyfinItem(
    jfItem,
    lib.library.use === 'anime',
    lib.episodesBySeries,
    ctx.watchThresholds,
    ctx.running?.get(jfItem.Id),
    ctx.deps.missing?.list(ctx.session.userId, jfItem, own)
  );
  if (jfItem.Type === 'Series') {
    item.sizeGB = sumGB(own);
    ctx.seasonsByItem.set(
      item.id,
      new Set(own.map((ep) => ep.ParentIndexNumber ?? 1).filter((s) => s > 0))
    );
    if (lib.library.use === 'anime') {
      ctx.animeSeries.set(item.id, {
        series: jfItem,
        files: own,
        known: [],
        thresholds: ctx.watchThresholds,
        rewatch: ctx.running?.get(jfItem.Id),
      });
    }
    if (own.some((ep) => (ep.ParentIndexNumber ?? 1) === 0)) {
      ctx.installedSpecialSeries.set(item.id, { series: jfItem, episodes: own });
    }
  }
  const mediaType: ArtworkMediaType = jfItem.Type === 'Movie' ? 'movie' : 'tv';
  applyArtworkAndAddedDate(ctx, item, mediaType);
  if (item.tmdbId > 0) ctx.installedTmdbKeys.add(tmdbMediaKey(mediaType, item.tmdbId));
  return { ...item, libraryId: lib.library.id };
}

function pruneInstalledCatalog(
  catalog: CatalogStore,
  allCatalog: CatalogMediaEntry[],
  installedTmdbKeys: Set<string>
): CatalogMediaEntry[] {
  const nowMs = Date.now();
  const kept: CatalogMediaEntry[] = [];
  for (const entry of allCatalog) {
    const key = tmdbMediaKey(catalogMediaType(entry.format), entry.tmdbId);
    // Another entry of the same series can be the one that is installed
    if (entry.entryId || entry.tmdbId <= 0 || !installedTmdbKeys.has(key)) {
      kept.push(entry);
      continue;
    }
    const addedMs = Date.parse(entry.addedAt || '');
    const keptMs = Date.parse(entry.keptAt || '');
    const recentMs = Math.max(Number.isFinite(addedMs) ? addedMs : 0, Number.isFinite(keptMs) ? keptMs : 0);
    // Omit while Jellyfin finishes its post-delete scan without deleting the catalog record
    if (recentMs > 0 && nowMs - recentMs < CATALOG_PRUNE_GRACE_MS) continue;
    catalog.remove(entry.id);
  }
  return kept;
}

function hasInstalledSpecials(episodes: JellyfinItemDto[], movies: SpecialMovieHint[]): boolean {
  const mapped = episodes.map((ep) => ({
    season: ep.ParentIndexNumber ?? 1,
    number: ep.IndexNumber ?? 1,
    title: ep.Name || `Episode ${ep.IndexNumber ?? 1}`,
    overview: ep.Overview || '',
    durationMin: ep.RunTimeTicks ? Math.max(1, Math.round(ep.RunTimeTicks / TICKS_PER_MINUTE)) : 0,
    airDate: ep.PremiereDate?.slice(0, 10) || '',
    downloaded: false,
    airsBeforeSeason: ep.AirsBeforeSeasonNumber,
    airsBeforeEpisode: ep.AirsBeforeEpisodeNumber,
    airsAfterSeason: ep.AirsAfterSeasonNumber,
  }));
  return hasStandaloneSpecials(
    classifySpecials(mapped, {
      usualRuntimeMin: usualRuntime(mapped.filter((ep) => ep.season > 0)),
      movies,
    })
  );
}

/** Ids of the series with installed specials that are more than the movies of the series. */
async function findInstalledSpecials(
  { deps, installedSpecialSeries }: InstalledItemContext,
  items: { id: string; category: CategoryTab; format: CatalogMediaEntry['format']; tmdbId: number }[]
): Promise<Set<string>> {
  const found = new Set<string>();
  const open: (() => Promise<void>)[] = [];
  const { seerr } = deps;
  for (const { id, category, format, tmdbId } of items) {
    const installed = installedSpecialSeries.get(id);
    if (!installed) continue;
    const { series, episodes } = installed;
    const key = tmdbMediaKey(catalogMediaType(format), tmdbId);
    const animeMovies = category === 'anime' ? (deps.genres?.getMovies(key) ?? []) : [];
    if (!hasInstalledSpecials(episodes, animeMovies)) continue;
    found.add(id);
    if (!seerr?.isOn) continue;
    open.push(async () => {
      const related = await seerr.findRelatedMovies(series.Name || '', series.OriginalTitle).catch(() => []);
      if (!hasInstalledSpecials(episodes, [...animeMovies, ...related])) found.delete(id);
    });
  }
  // The library never waits long for a movie search
  const searches = mapLimit(open, PARALLEL_SEARCHES, (search) => search());
  if (open.length > 0) await Promise.race([searches, sleep(FACTS_WAIT_MS)]);
  return found;
}

/** Loads and merges live Jellyfin items with saved Not Installed catalog entries. */
export async function loadUnifiedLibrary(
  deps: LibraryCatalogDeps,
  session: LibrarySession,
  syncers: {
    syncAddedDate: ReturnType<typeof createAddedDateSyncer>;
    syncCustomArtwork: InstalledItemContext['syncCustomArtwork'];
  }
) {
  const [libraries, watchThresholds] = await Promise.all([
    loadLibraries(deps.jellyfin, session, deps.getLibraryUses?.()),
    resolveWatchThresholds(deps.jellyfin, deps.keyLoader, session.jellyfinToken),
  ]);
  const allCatalog = deps.catalog.list();
  const filled = await deps.history?.fill(session, libraries);
  const running = deps.rewatches?.fill(session, libraries, filled?.titles ?? []);
  const ctx: InstalledItemContext = {
    deps,
    session,
    watchThresholds,
    catalogByTmdb: buildCatalogIndex(allCatalog),
    running,
    syncAddedDate: syncers.syncAddedDate,
    syncCustomArtwork: syncers.syncCustomArtwork,
    seasonsByItem: new Map(),
    installedSpecialSeries: new Map(),
    installedTmdbKeys: new Set(),
    animeSeries: new Map(),
  };

  const installedItems = libraries.flatMap((lib) =>
    lib.items.map((jfItem) => mapInstalledEntry(ctx, lib, jfItem))
  );
  const rawCatalog = pruneInstalledCatalog(deps.catalog, allCatalog, ctx.installedTmdbKeys);
  const listed = [...installedItems, ...rawCatalog.map((entry) => mapCatalogEntry(entry, deps.artwork))];
  const refOf = (item: { format: CatalogMediaEntry['format']; tmdbId: number }) => ({
    mediaType: catalogMediaType(item.format),
    tmdbId: item.tmdbId,
  });
  const keyOf = (item: Parameters<typeof refOf>[0]) => `${catalogMediaType(item.format)}:${item.tmdbId}`;
  const anime = listed.filter((item) => item.category === 'anime' && item.tmdbId > 0);
  // Populate anime movie hints first so titleFacts computes hasSpecials with them
  await deps.genres?.refresh(anime.map((item) => ({ ...item, key: keyOf(item) })), FACTS_WAIT_MS);
  await deps.facts?.refresh(listed.map(refOf), FACTS_WAIT_MS);

  const withSpecials = await findInstalledSpecials(
    ctx,
    installedItems.filter((item) => !deps.facts?.get(refOf(item))?.hasSpecials)
  );
  const leftTitles = deps.profiles?.getLeftTitles(session.userId) ?? {};
  const findStatuses = await deps.history?.createStatusFinder(session.userId);
  for (const item of installedItems) {
    const input = ctx.animeSeries.get(item.id);
    if (input) input.known = deps.facts?.getEpisodes(item.tmdbId) ?? [];
  }
  const items = listed.map((item) => {
      const known = deps.facts?.get(refOf(item));
      const leftAt = leftTitles[item.id.replace(/^jf-/, '')];
      const lastPlayedAt = 'lastPlayedAt' in item ? item.lastPlayedAt : '';
      const isLeft = Boolean(leftAt) && !(Date.parse(lastPlayedAt || '') > Date.parse(leftAt));
      const isInstalledMovie = item.libraryStatus === 'ready' && catalogMediaType(item.format) === 'movie';
      const shown = {
        ...withAnimeGenres(withFacts(item, known), deps.genres?.get(keyOf(item))),
        shelved: filled?.shelved.has(item.id) || isLeft || undefined,
        listStatuses: item.category === 'anime' ? findStatuses?.(keyOf(item)) : undefined,
        hasSpecials: known?.hasSpecials || withSpecials.has(item.id) || undefined,
        newSeason: findNewSeason(known, ctx.seasonsByItem.get(item.id) ?? new Set()),
        upcoming: isInstalledMovie ? undefined : findUpcoming(known),
      };
      const episodes = (catalogMediaType(item.format) === 'tv' && deps.facts?.getEpisodes(item.tmdbId)) || [];
      return withJoined(shown, findJoined(episodes, deps.genres?.getRuns(keyOf(item))));
    });
  return {
    items: (await deps.anime?.split(session.userId, items, ctx.animeSeries, FACTS_WAIT_MS)) ?? items,
  };
}
