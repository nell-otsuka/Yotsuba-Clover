import type { Context } from 'react';
import { createContext, useContext } from 'react';
import type { SyncplayController } from '../../hooks/useSyncplay';
import type { useWatchController } from '../../hooks/useWatchController';
import type { MediaItem, UserAccount } from '../../types';
import type { WatchExternalPlayerProps, WatchViewActions } from './WatchView';

type WatchController = ReturnType<typeof useWatchController>;

export interface WatchPlayer extends Omit<WatchController, 'live'> {
  item: MediaItem;
  currentUser: UserAccount;
  sync: SyncplayController;
  externalPlayer: WatchExternalPlayerProps;
  actions: WatchViewActions;
}

/** The player of the open title. It stays the same object while only the time moves on. */
export const WatchPlayerContext = createContext<WatchPlayer | null>(null);

/** What changes several times a second. Only read it where that is shown, never around the video. */
export const WatchLiveContext = createContext<WatchController['live'] | null>(null);

function useInsideWatchView<T>(context: Context<T | null>): T {
  const value = useContext(context);
  if (value === null) throw new Error('Only works inside WatchView');
  return value;
}

export const useWatchPlayer = () => useInsideWatchView(WatchPlayerContext);
export const useWatchLive = () => useInsideWatchView(WatchLiveContext);

/** The episodes before and after this one, or null when there are none. */
export function getEpisodePager({ epState, selectEpisode }: WatchPlayer) {
  const { prevEpObj, nextEpObj } = epState;
  if (!prevEpObj && !nextEpObj) return null;
  return {
    onPrevious: prevEpObj ? () => selectEpisode(prevEpObj.number, prevEpObj.season ?? 1) : undefined,
    onNext: nextEpObj ? () => selectEpisode(nextEpObj.number, nextEpObj.season ?? 1) : undefined,
  };
}
