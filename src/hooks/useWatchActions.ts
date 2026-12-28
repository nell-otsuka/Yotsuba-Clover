import type { MutableRefObject } from 'react';
import { useCallback } from 'react';
import type { EpisodeItem, MediaItem } from '../types';
import { formatEpisodeLabel, formatEpisodeName } from '../utils/format';
import { reactToPick } from '../utils/watchPartyPick';
import type { WatchProgressUpdate } from '../utils/watchProgress';
import type { RoomPick, SyncplayController } from './useSyncplay';

interface UseWatchActionsOptions {
  item: MediaItem;
  currentEpisode: EpisodeItem | undefined;
  playingSeason: number;
  durationSec: number;
  isPlaying: boolean;
  setCurrentTime: (sec: number) => void;
  setIsPlaying: (playing: boolean) => void;
  setPlayingSeason: (season: number) => void;
  setBrowsingSeason: (season: number) => void;
  setEpNum: (ep: number) => void;
  sync: SyncplayController;
  playLock: string | null;
  progressDirtyRef: MutableRefObject<boolean>;
  userChoseWebRef: MutableRefObject<boolean>;
  setInMpv: (inMpv: boolean) => void;
  flushDirtyProgress: () => void;
  triggerSeek: (sec: number, save?: boolean) => void;
  currentPosition: () => number;
  showNote: (text: string, error?: boolean) => void;
  onEpisodeChange?: (seasonNumber: number, episodeNumber: number) => void;
  onWatchProgress: (item: MediaItem, update: WatchProgressUpdate) => void;
  followPickRef: MutableRefObject<(pick: RoomPick) => void>;
}

function episodeLabelFor(item: MediaItem, epNum: number, seasonNum: number): string {
  const target = item.episodes?.find((e) => (e.season ?? 1) === seasonNum && e.number === epNum);
  return target ? formatEpisodeLabel(item, target) : formatEpisodeName(item, epNum, seasonNum);
}

function useEpisodeSelection(options: UseWatchActionsOptions) {
  const {
    item, currentEpisode, playingSeason, isPlaying, sync,
    setCurrentTime, setIsPlaying, setPlayingSeason, setBrowsingSeason, setEpNum,
    flushDirtyProgress, onEpisodeChange, followPickRef,
  } = options;

  const switchEpisode = useCallback(
    (nextEp: number, nextSeason: number) => {
      flushDirtyProgress();
      const target = item.episodes?.find((e) => (e.season ?? 1) === nextSeason && e.number === nextEp);
      setPlayingSeason(nextSeason);
      setBrowsingSeason(target?.displaySeason ?? nextSeason);
      setEpNum(nextEp);
      onEpisodeChange?.(nextSeason, nextEp);
      setCurrentTime(0);
      if (!sync.connected) setIsPlaying(true);
    },
    [flushDirtyProgress, item.episodes, setPlayingSeason, setBrowsingSeason, setEpNum, onEpisodeChange, setCurrentTime, sync.connected, setIsPlaying]
  );

  const selectEpisode = useCallback(
    (nextEp: number, nextSeason = playingSeason) => {
      switchEpisode(nextEp, nextSeason);
      if (!sync.connected) return;
      // A paused room would otherwise keep the last episode's position
      sync.sendAction(0, !isPlaying, true);
      const code = episodeLabelFor(item, nextEp, nextSeason);
      sync.pushSystem(`Switched to ${code}`);
      sync.pick({ itemId: item.id, season: nextSeason, episode: nextEp, label: `${item.title} ${code}` });
    },
    [playingSeason, switchEpisode, sync, isPlaying, item]
  );

  // Set while rendering: a pick that waited for the player arrives in its first effects
  followPickRef.current = (pick: RoomPick) => {
    const reaction = reactToPick(pick, {
      itemId: item.id,
      season: currentEpisode ? playingSeason : undefined,
      episode: currentEpisode?.number,
    });
    if (reaction.kind === 'follow') {
      switchEpisode(reaction.episode, reaction.season);
      sync.pushSystem(`${pick.username} switched to ${episodeLabelFor(item, reaction.episode, reaction.season)}`);
    } else if (reaction.kind === 'tell') {
      sync.pushSystem(
        pick.syncToRoom
          ? `The room is watching ${pick.label}`
          : `${pick.username} opened ${pick.label}`
      );
    }
  };

  return selectEpisode;
}

export function useWatchActions(options: UseWatchActionsOptions) {
  const {
    item, currentEpisode, playingSeason, durationSec, isPlaying, sync, playLock,
    setIsPlaying, progressDirtyRef, userChoseWebRef, setInMpv,
    triggerSeek, currentPosition, showNote, onWatchProgress,
  } = options;

  const selectEpisode = useEpisodeSelection(options);

  const handleTogglePlay = useCallback(() => {
    const next = !isPlaying;
    // In a watch party, Play waits until everyone is ready. Pausing always works.
    if (next && playLock) {
      showNote(playLock, true);
      return;
    }
    setIsPlaying(next);
    sync.sendAction(currentPosition(), !next, false);
  }, [isPlaying, playLock, showNote, setIsPlaying, sync, currentPosition]);

  const leaveMpv = useCallback(() => {
    userChoseWebRef.current = true;
    const pos = currentPosition();
    if (progressDirtyRef.current) {
      onWatchProgress(item, {
        positionSec: pos,
        durationSec,
        seasonNumber: currentEpisode ? playingSeason : undefined,
        episodeNumber: currentEpisode?.number,
      });
    }
    // The video here takes over where MPV was
    triggerSeek(pos);
    if (!sync.connected) setIsPlaying(false);
    setInMpv(false);
  }, [
    userChoseWebRef, currentPosition, progressDirtyRef, onWatchProgress, item,
    durationSec, currentEpisode, playingSeason, triggerSeek, sync.connected, setIsPlaying, setInMpv,
  ]);

  return { selectEpisode, handleTogglePlay, leaveMpv };
}
