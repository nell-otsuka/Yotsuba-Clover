import { useEffect, useState } from 'react';
import type { ExternalRoomRequest, MediaItem, SavedRoom, WatchParty } from '../types';
import { findByAddress } from '../utils/cards';
import { isInCollection } from '../utils/collections';
import { isMovieFormat } from '../utils/format';
import { MAX_SAVED_ROOMS } from '../utils/savedRooms';
import { isSeen } from '../utils/watchAction';
import type { AppDataState } from './useAppData';
import type { AppModalsState } from './useAppModals';
import type { AppNavigationState, AppRouterState } from './useAppNavigation';
import type { useExternalPlayers } from './useExternalPlayers';
import type { NotifyFn } from './useToasts';

interface WatchActionContext {
  data: AppDataState;
  nav: AppNavigationState;
  modals: AppModalsState;
  external: ReturnType<typeof useExternalPlayers>;
  router: AppRouterState;
  notify: NotifyFn;
  setWatchInMpv: (next: boolean) => void;
}

function buildPartyActions({ data, nav, external, router, notify, setWatchInMpv }: WatchActionContext) {
  const { currentUser, updateMyProfile } = data.accounts;
  const { route, pushRoute, replaceRoute } = router;

  /** Opens what a room plays. False when it is not in the library. */
  const openParty = ({ playing }: WatchParty): boolean => {
    const item = playing && findByAddress(data.items, playing.itemId, playing);
    if (!playing || !item) return false;
    nav.primeItemDetail(item);
    if (route.kind !== 'watch') {
      setWatchInMpv(Boolean(external.players?.mpv && currentUser?.defaultPlayer === 'mpv'));
    }
    const next = {
      kind: 'watch' as const,
      itemId: item.id,
      season: playing.season,
      episode: playing.episode,
    };
    if (route.kind === 'watch' && route.itemId === item.id) {
      replaceRoute(next, { scrollTop: false });
    } else {
      pushRoute(next);
    }
    return true;
  };

  const joinParty = (party: WatchParty) => {
    data.sync.join({ name: party.name, server: party.server });
    openParty(party);
  };

  const joinExternalRoom = (room: ExternalRoomRequest) => {
    data.sync.join(room);
  };

  const saveRooms = (savedSyncplayRooms: SavedRoom[]) => {
    if (savedSyncplayRooms.length > MAX_SAVED_ROOMS) {
      notify(`Only ${MAX_SAVED_ROOMS} Rooms Can Be Saved`, 'Remove one first', 'warning');
      return;
    }
    void updateMyProfile({ savedSyncplayRooms });
  };

  return { openParty, joinParty, joinExternalRoom, saveRooms };
}

function buildPlaybackActions({ data, nav, modals, external, router, notify, setWatchInMpv }: WatchActionContext) {
  const { currentUser } = data.accounts;

  const watchItem = (
    item: MediaItem,
    epNumber?: number,
    seasonNumber?: number,
    openInMpv = false
  ) => {
    if (openInMpv && !external.requireMpv()) return;
    setWatchInMpv(
      Boolean(external.players?.mpv && (openInMpv || currentUser?.defaultPlayer === 'mpv'))
    );
    nav.primeItemDetail(item);
    const isMovie = isMovieFormat(item.format);
    const episode = isMovie ? undefined : (epNumber ?? item.resumeEpisode);
    const season = isMovie
      ? undefined
      : (seasonNumber ?? item.resumeSeason ?? (episode !== undefined ? 1 : undefined));
    router.pushRoute({ kind: 'watch', itemId: item.id, season, episode });
  };

  const loadSeasons = async (item: MediaItem): Promise<MediaItem | null> => {
    const hasListed = (target: MediaItem) =>
      Boolean(target.episodes?.length) &&
      (!target.entryId || target.episodes!.some((ep) => !ep.unlisted));
    if (item.episodes?.length) {
      if (hasListed(item)) return item;
      notify('Not Listed Yet', item.title, 'warning');
      return null;
    }
    const full = { ...item, ...(await data.library.loadItemDetail(item)) };
    if (hasListed(full)) return full;
    notify(
      full.entryId && full.episodes?.length ? 'Not Listed Yet' : 'Could Not Load Seasons',
      item.title,
      'warning'
    );
    return null;
  };

  const askRewatch = async (item: MediaItem, inMpv = false, season?: number) => {
    const full = isMovieFormat(item.format) ? item : await loadSeasons(item);
    if (full) modals.setRewatchRequest({ item: full, inMpv, season });
  };

  const watchTitle = (item: MediaItem, inMpv = false) => {
    if (inMpv && !external.requireMpv()) return;
    if (isSeen(item)) void askRewatch(item, inMpv);
    else watchItem(item, item.resumeEpisode, item.resumeSeason, inMpv);
  };

  const handleShuffle = () => {
    if (!data.library.libraryLoaded) {
      notify('The Library Is Still Loading', undefined, 'neutral');
      return;
    }
    const pool = data.items.filter(
      (i) =>
        i.libraryStatus === 'ready' &&
        (!nav.openedCollection || isInCollection(i, nav.openedCollection))
    );
    const pick = pool[Math.floor(Math.random() * pool.length)];
    if (pick) nav.openItem(pick);
    else {
      const place = nav.openedCollection ? ` in ${nav.openedCollection.name}` : '';
      notify(`Nothing Installed${place} Yet`, undefined, 'neutral');
    }
  };

  return { watchItem, loadSeasons, askRewatch, watchTitle, handleShuffle };
}

interface UseAppWatchActionsArgs {
  data: AppDataState;
  nav: AppNavigationState;
  modals: AppModalsState;
  external: ReturnType<typeof useExternalPlayers>;
  router: AppRouterState;
  notify: NotifyFn;
}

/** Handles playback navigation, watch-party entry, rewatch prompts, saved rooms, and shuffle. */
export function useAppWatchActions(args: UseAppWatchActionsArgs) {
  const [watchInMpv, setWatchInMpv] = useState(false);
  useEffect(() => {
    if (args.router.route.kind !== 'watch') setWatchInMpv(false);
  }, [args.router.route.kind]);

  const ctx: WatchActionContext = { ...args, setWatchInMpv };
  return {
    watchInMpv,
    ...buildPlaybackActions(ctx),
    ...buildPartyActions(ctx),
  };
}

export type AppWatchActions = ReturnType<typeof useAppWatchActions>;
