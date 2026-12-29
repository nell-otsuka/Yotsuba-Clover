import type { MutableRefObject } from 'react';
import { useEffect, useState } from 'react';
import { libraryApi } from '../api/libraryApi';
import type { AnimeCardResponse, TmdbDetailResponse } from '../api/libraryApi';
import type { MediaItem, UserAccount } from '../types';
import type { Features } from '../utils/features';
import type { AppRoute } from '../utils/routes';
import { homeRoute, parseCardId, parseTmdbItemId } from '../utils/routes';
import type { NotifyFn } from './useToasts';

export function detailHydrationKey(routeItemId: string, item: MediaItem): string {
  return `${routeItemId}:${item.id}:${item.libraryStatus}:${item.installedEpisodes ?? 0}`;
}

export function buildHydratedDiscoverItem(
  routeItemId: string,
  tmdbId: number,
  detail: TmdbDetailResponse
): MediaItem {
  return {
    id: routeItemId,
    tmdbId,
    category: detail.category,
    format: detail.format,
    title: detail.title,
    year: detail.year,
    releaseDate: detail.releaseDate,
    rating: detail.rating,
    ratingVotes: detail.ratingVotes,
    poster: detail.poster,
    backdrop: detail.backdrop || detail.poster,
    overview: detail.overview || '',
    genres: detail.genres,
    tmdbGenres: detail.tmdbGenres,
    runtimeMin: detail.runtimeMin || 0,
    seasonsCount: detail.seasonsCount,
    joined: detail.joined,
    episodesCount: detail.episodesCount,
    releaseStatus: detail.releaseStatus,
    studio: detail.studio || '',
    studios: detail.studios,
    libraryStatus: 'discover',
    inWatchlist: false,
    cast: detail.cast,
    seasons: detail.seasons,
    episodes: detail.episodes,
    isDetailLoaded: true,
  };
}

function buildCardItem(id: string, card: AnimeCardResponse): MediaItem {
  return { ...card, id, libraryStatus: 'discover', inWatchlist: false, isDetailLoaded: true };
}

/** Loads a title that is not in the library, or null when the address is none. */
function findLoader(routeItemId: string): (() => Promise<MediaItem>) | null {
  const entryId = parseCardId(routeItemId);
  if (entryId) {
    return async () => buildCardItem(routeItemId, await libraryApi.getAnimeCard(entryId));
  }
  const tmdb = parseTmdbItemId(routeItemId);
  if (!tmdb) return null;
  const { mediaType, tmdbId } = tmdb;
  return async () =>
    buildHydratedDiscoverItem(routeItemId, tmdbId, await libraryApi.getTmdbDetail(mediaType, tmdbId));
}

interface ExistingItemSyncArgs {
  routeKind: AppRoute['kind'];
  routeItemId: string;
  routeSeason: number | 'all' | undefined;
  resolvedItem: MediaItem;
  hydratedDetailRef: MutableRefObject<string | null>;
  loadItemDetail: (item: MediaItem) => Promise<Partial<MediaItem> | null>;
  replaceRoute: (next: AppRoute, options?: { scrollTop?: boolean }) => void;
}

function syncExistingRouteItem(args: ExistingItemSyncArgs) {
  const { routeKind, routeItemId, routeSeason, resolvedItem, hydratedDetailRef } = args;
  const isMoved =
    resolvedItem.id !== routeItemId && (resolvedItem.entryId || !parseTmdbItemId(routeItemId));
  if (routeKind === 'title' && isMoved) {
    // A card is one season
    const season = resolvedItem.entryId ? undefined : routeSeason;
    args.replaceRoute({ kind: 'title', itemId: resolvedItem.id, season });
    return;
  }
  if (routeKind === 'watch' && !resolvedItem.jellyfinId && resolvedItem.libraryStatus !== 'ready') {
    args.replaceRoute({ kind: 'title', itemId: resolvedItem.id }, { scrollTop: true });
    return;
  }
  const detailKey = detailHydrationKey(routeItemId, resolvedItem);
  if (hydratedDetailRef.current !== detailKey) {
    hydratedDetailRef.current = detailKey;
    void args.loadItemDetail(resolvedItem);
  }
}

function shouldWaitForDownloads(
  routeItemId: string,
  canViewAdmin: boolean,
  features: Features,
  downloadsLoaded: boolean
): boolean {
  return routeItemId.startsWith('download-') && canViewAdmin && features.downloads && !downloadsLoaded;
}

interface UseRouteDetailHydrationArgs {
  currentUser: UserAccount | null;
  canViewAdmin: boolean;
  features: Features;
  routeKind: AppRoute['kind'];
  routeItemId: string | null;
  routeSeason: number | 'all' | undefined;
  resolvedItem: MediaItem | null;
  libraryLoaded: boolean;
  downloadsLoaded: boolean;
  hydratedDetailRef: MutableRefObject<string | null>;
  loadItemDetail: (item: MediaItem) => Promise<Partial<MediaItem> | null>;
  setOpenedExternalItem: (item: MediaItem | null) => void;
  replaceRoute: (next: AppRoute, options?: { scrollTop?: boolean }) => void;
  notify: NotifyFn;
}

interface HydrateMissingArgs {
  routeItemId: string;
  load: () => Promise<MediaItem>;
  features: Features;
  hydratedDetailRef: MutableRefObject<string | null>;
  setOpenedExternalItem: (item: MediaItem | null) => void;
  setResolvingTitleId: (id: string | null) => void;
  replaceRoute: (next: AppRoute, options?: { scrollTop?: boolean }) => void;
  notify: NotifyFn;
}

function startHydration(args: HydrateMissingArgs): () => void {
  let cancelled = false;
  args.setResolvingTitleId(args.routeItemId);
  args
    .load()
    .then((hydrated) => {
      if (cancelled) return;
      args.hydratedDetailRef.current = detailHydrationKey(args.routeItemId, hydrated);
      args.setOpenedExternalItem(hydrated);
    })
    .catch(() => {
      if (cancelled) return;
      args.notify('Could Not Open This Title', 'Try again in a moment', 'warning');
      args.replaceRoute(homeRoute(args.features), { scrollTop: true });
    })
    .finally(() => {
      if (!cancelled) args.setResolvingTitleId(null);
    });
  return () => {
    cancelled = true;
  };
}

/** Hydrates detail metadata on title/watch visits and resolves direct Discover links after refresh. */
export function useRouteDetailHydration(args: UseRouteDetailHydrationArgs) {
  const [resolvingTitleId, setResolvingTitleId] = useState<string | null>(null);
  const { currentUser, canViewAdmin, features, routeKind, routeItemId, routeSeason } = args;
  const { resolvedItem, libraryLoaded, downloadsLoaded, hydratedDetailRef } = args;
  const { loadItemDetail, setOpenedExternalItem, replaceRoute, notify } = args;

  useEffect(() => {
    if (!currentUser || !routeItemId) {
      hydratedDetailRef.current = null;
      setResolvingTitleId(null);
      return;
    }
    if (resolvedItem) {
      setResolvingTitleId(null);
      syncExistingRouteItem({
        routeKind,
        routeItemId,
        routeSeason,
        resolvedItem,
        hydratedDetailRef,
        loadItemDetail,
        replaceRoute,
      });
      return;
    }
    if (!libraryLoaded || shouldWaitForDownloads(routeItemId, canViewAdmin, features, downloadsLoaded)) {
      return;
    }
    const load =
      routeKind === 'title' && canViewAdmin && features.discover ? findLoader(routeItemId) : null;
    if (!load) {
      notify('This Title Is Not in the Library', 'It may have been removed', 'warning');
      replaceRoute(homeRoute(features), { scrollTop: true });
      return;
    }
    return startHydration({
      routeItemId,
      load,
      features,
      hydratedDetailRef,
      setOpenedExternalItem,
      setResolvingTitleId,
      replaceRoute,
      notify,
    });
  }, [
    currentUser, canViewAdmin, features, routeKind, routeItemId, routeSeason,
    resolvedItem, libraryLoaded, downloadsLoaded, hydratedDetailRef,
    loadItemDetail, setOpenedExternalItem, replaceRoute, notify,
  ]);

  return resolvingTitleId;
}
