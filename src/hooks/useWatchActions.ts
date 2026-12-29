import { useCallback } from 'react';
import type { MediaItem } from '../types';
import { formatEpisodeLabel, formatEpisodeName } from '../utils/format';
import { resolvePlayableJellyfinId } from '../utils/playbackHelpers';
import { reactToPick } from '../utils/watchPartyPick';
import type { WatchProgressUpdate } from '../utils/watchProgress';
import type { usePlayer } from './usePlayer';
import type { RoomPick, SyncplayController } from './useSyncplay';
import type { useWatchControls } from './useWatchControls';
import type { useWatchEpisodeState } from './useWatchEpisodeState';
import type { WatchSession } from './useWatchSession';

interface UseWatchActionsOptions {
  item: MediaItem;
  session: WatchSession;
  epState: ReturnType<typeof useWatchEpisodeState>;
  player: Pick<ReturnType<typeof usePlayer>, 'isPlaying' | 'setIsPlaying' | 'setCurrentTime'>;
  controls: Pick<ReturnType<typeof useWatchControls>, 'userChoseWebRef' | 'setInMpv'>;
  sync: SyncplayController;
  playLock: string | null;
  durationSec: number;
  currentPosition: () => number;
  showNote: (text: string, error?: boolean) => void;
  onEpisodeChange?: (seasonNumber: number, episodeNumber: number) => void;
  onWatchProgress: (item: MediaItem, update: WatchProgressUpdate) => void;
}

function episodeLabelFor(item: MediaItem, epNum: number, seasonNum: number): string {
  const target = item.episodes?.find((e) => (e.season ?? 1) === seasonNum && e.number === epNum);
  return target ? formatEpisodeLabel(item, target) : formatEpisodeName(item, epNum, seasonNum);
}

function useEpisodeSelection(options: UseWatchActionsOptions) {
  const { item, sync, onEpisodeChange } = options;
  const { flushDirtyProgress, startAtZero } = options.session;
  const { currentEpisode, playingSeason, playableJellyfinId, setPlayingSeason, setBrowsingSeason, setEpNum } = options.epState;
  const { isPlaying, setIsPlaying, setCurrentTime } = options.player;

  const switchEpisode = useCallback(
    (nextEp: number, nextSeason: number) => {
      flushDirtyProgress();
      const target = item.episodes?.find((e) => (e.season ?? 1) === nextSeason && e.number === nextEp);
      const nextId = resolvePlayableJellyfinId(item, nextEp, nextSeason);
      // Two episodes can share one file, which then just goes on
      if (sync.connected && nextId && nextId !== playableJellyfinId) {
        startAtZero(nextId);
      }
      setPlayingSeason(nextSeason);
      setBrowsingSeason(target?.displaySeason ?? nextSeason);
      setEpNum(nextEp);
      onEpisodeChange?.(nextSeason, nextEp);
      setCurrentTime(0);
      if (!sync.connected) setIsPlaying(true);
    },
    [
      flushDirtyProgress, sync.connected, playableJellyfinId, startAtZero,
      item, setPlayingSeason, setBrowsingSeason, setEpNum, onEpisodeChange, setCurrentTime, setIsPlaying,
    ]
  );

  const selectEpisode = useCallback(
    (nextEp: number, nextSeason = playingSeason) => {
      // The others would jump to the start while the video here goes on
      if (sync.connected && nextEp === currentEpisode?.number && nextSeason === playingSeason) return;
      switchEpisode(nextEp, nextSeason);
      if (!sync.connected) return;
      const code = episodeLabelFor(item, nextEp, nextSeason);
      sync.pushSystem(`Switched to ${code}`);
      sync.pick({ itemId: item.id, season: nextSeason, episode: nextEp, label: `${item.title} ${code}` });
      // A paused room would otherwise keep the last episode's position
      sync.sendAction(0, !isPlaying, true);
    },
    [playingSeason, currentEpisode?.number, switchEpisode, sync, isPlaying, item]
  );

  /** Goes along when someone in the room picks an episode, or says what they opened. */
  const followPick = (pick: RoomPick) => {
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

  return { selectEpisode, followPick };
}

export function useWatchActions(options: UseWatchActionsOptions) {
  const { item, durationSec, sync, playLock, currentPosition, showNote, onWatchProgress } = options;
  const { currentEpisode, playingSeason } = options.epState;
  const { isPlaying, setIsPlaying } = options.player;
  const { userChoseWebRef, setInMpv } = options.controls;
  const { progressDirtyRef, triggerSeek } = options.session;

  const { selectEpisode, followPick } = useEpisodeSelection(options);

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

  return { selectEpisode, followPick, handleTogglePlay, leaveMpv };
}
