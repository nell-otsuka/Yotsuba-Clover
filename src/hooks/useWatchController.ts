import { useCallback, useEffect } from 'react';
import type { ProgressReport } from '../api/playbackApi';
import { DEFAULT_WATCH_THRESHOLDS } from '../types';
import type { MediaItem, UserAccount, WatchThresholds } from '../types';
import { buildAniListQuery, isOnAniList } from '../utils/anilist';
import type { WatchProgressUpdate } from '../utils/watchProgress';
import { useAniListSync } from './useAniListSync';
import { useEscapeKey } from './useEscapeKey';
import { useFeatures } from './useFeatures';
import { usePlayer } from './usePlayer';
import { usePlayerKeyboard } from './usePlayerKeyboard';
import { useScreenshot } from './useScreenshot';
import { useStableObject } from './useStableObject';
import type { SyncplayController } from './useSyncplay';
import type { NotifyFn } from './useToasts';
import { useWatchActions } from './useWatchActions';
import { useWatchControls } from './useWatchControls';
import { useWatchEpisodeState } from './useWatchEpisodeState';
import type { WatchSession } from './useWatchSession';
import { useWatchSession } from './useWatchSession';
import { useWatchSkipAndProgress } from './useWatchSkipAndProgress';
import { useWatchStream } from './useWatchStream';
import { useWatchPartyState, useWatchSyncplay } from './useWatchSyncplay';

export interface WatchControllerInput {
  item: MediaItem;
  currentUser: UserAccount;
  sync: SyncplayController;
  season?: number;
  episode?: number;
  watchThresholds?: WatchThresholds;
  subtitlesVersion?: number;
  startInMpv: boolean;
  sequel?: { title: string; onOpen: () => void };
  onEpisodeChange?: (seasonNumber: number, episodeNumber: number) => void;
  onWatchProgress: (item: MediaItem, update: WatchProgressUpdate) => void;
  onSaveProgress: (item: MediaItem, report: ProgressReport) => Promise<void>;
  onUpdateProfile: (patch: Partial<UserAccount>) => void;
  onNotify: NotifyFn;
}

/** The episode, its stream and the player, each from the one before. */
function useWatchPlayback(
  input: WatchControllerInput,
  controls: ReturnType<typeof useWatchControls>,
  session: WatchSession,
  party: ReturnType<typeof useWatchPartyState>,
  subtitleCodes: string[]
) {
  const { item, currentUser, sync } = input;
  const epState = useStableObject(useWatchEpisodeState({
    item,
    initialSeason: input.season,
    initialEpisode: input.episode,
    skipRecaps: currentUser.skipRecaps,
    onEpisodeLeft: session.flushDirtyProgress,
  }));
  const { hasEpisodes, playingSeason, epNum } = epState;
  const { bufferedPct, ...streamState } = useWatchStream({
    item, currentUser, subtitleCodes, hasEpisodes, playingSeason, epNum,
    playableJellyfinId: epState.playableJellyfinId,
    waitingForEpisodes: epState.waitingForEpisodes,
    notInstalledTitle: epState.notInstalledTitle,
    subtitlesVersion: input.subtitlesVersion ?? 0,
    episodeDurationMin: epState.currentEpisode?.durationMin,
    onStreamReset: session.resetForStream,
  });
  const { currentTime, ...playerState } = usePlayer({
    item, currentUser, initialTimeSec: streamState.startSec,
    episodeKey: hasEpisodes ? `${item.id}:${playingSeason}:${epNum}` : item.id,
    syncRate: party.inWatchParty ? party.syncRate : null,
    playLock: party.playLock,
    playerRef: controls.playerRef,
    onUpdateProfile: input.onUpdateProfile,
  });
  const player = useStableObject(playerState);

  const { mpvPositionRef, videoElementRef } = controls;
  const { currentTimeRef } = player;
  const currentPosition = useCallback(() => {
    if (mpvPositionRef.current) return mpvPositionRef.current();
    const video = videoElementRef.current;
    return video && video.readyState >= 1 ? video.currentTime : currentTimeRef.current;
  }, [mpvPositionRef, videoElementRef, currentTimeRef]);

  const hasRightRail =
    hasEpisodes || epState.waitingForEpisodes || (currentUser.syncplayEnabled && (sync.connected || sync.connecting));
  return {
    epState, stream: useStableObject(streamState), player, currentTime, bufferedPct, currentPosition,
    hasRightRail, effectiveTheaterMode: !hasRightRail || player.theaterMode,
  };
}

function useWatchAniListBridge(
  input: WatchControllerInput,
  epState: ReturnType<typeof useWatchEpisodeState>,
  watchedPct: number,
  thresholdPct: number
) {
  const { item, currentUser, onNotify, onUpdateProfile } = input;
  const isAnimeMovie = item.format === 'anime-movie';
  const anilist = useAniListSync({
    enabled:
      item.category === 'anime' &&
      currentUser.anilistConnected &&
      (isAnimeMovie || isOnAniList(item, epState.currentEpisode)),
    query: buildAniListQuery(item, epState.seasonGroups, epState.playingSeason, epState.currentEpisode?.number ?? 1),
    autoSync: currentUser.anilistAutoSync,
    thresholdPct,
    watchedPct,
    onNotify,
    onDisconnected: () => {
      onUpdateProfile({ anilistConnected: false, anilistUsername: undefined, anilistHistory: false });
      onNotify('AniList Disconnected', 'Connect it again in Settings', 'warning');
    },
  });
  return { isAnimeMovie, anilist };
}

export function useWatchController(input: WatchControllerInput) {
  const { item, currentUser, sync } = input;
  const watchThresholds = input.watchThresholds ?? DEFAULT_WATCH_THRESHOLDS;
  const { subtitleLanguage, canDownload } = useFeatures();
  const controls = useStableObject(useWatchControls(input.startInMpv));
  const screenshot = useStableObject(useScreenshot(controls.playerRef, controls.touch));
  const session = useWatchSession(input.onWatchProgress);
  const party = useStableObject(useWatchPartyState(currentUser, sync));
  const playback = useWatchPlayback(input, controls, session, party, subtitleLanguage.codes);
  const { epState, stream, player, currentTime, bufferedPct, currentPosition, hasRightRail, effectiveTheaterMode } = playback;

  const { followPick, ...watchActions } = useWatchActions({
    item, session, epState, player, controls, sync, playLock: party.playLock,
    durationSec: stream.durationSec, currentPosition, showNote: screenshot.show,
    onEpisodeChange: input.onEpisodeChange, onWatchProgress: input.onWatchProgress,
  });
  const syncState = useStableObject(useWatchSyncplay({
    item, currentUser, sync, party, session, epState, player, durationSec: stream.durationSec,
    effectiveTheaterMode, oneColumn: controls.oneColumn, inMpv: controls.inMpv, currentPosition, followPick,
  }));
  useEscapeKey(syncState.fsChatOpen, () => syncState.setFsChatOpen(false));

  const { watchedPct, ...skipState } = useWatchSkipAndProgress({
    item, session, epState, stream, player, currentTime, watchThresholds,
    sequel: input.sequel, inWatchParty: party.inWatchParty, touch: controls.touch, currentPosition,
    sendSyncAction: sync.sendAction, onSelectEpisode: watchActions.selectEpisode,
    onWatchProgress: input.onWatchProgress, onSaveProgress: input.onSaveProgress, onNotify: input.onNotify,
  });
  const skipProgress = useStableObject(skipState);
  usePlayerKeyboard({
    player, speedLocked: party.inWatchParty,
    onSeekBy: skipProgress.seekBy, onTogglePlay: watchActions.handleTogglePlay,
  });

  const { syncPlayingVisibility } = controls;
  useEffect(() => syncPlayingVisibility(player.isPlaying), [player.isPlaying, syncPlayingVisibility]);
  const { isAnimeMovie, anilist } = useWatchAniListBridge(input, epState, watchedPct, watchThresholds.maxResumePct);
  const controlsVisible =
    controls.inMpv || Boolean(controls.openMenu) || controls.mouseActive || skipProgress.isScrubbing ||
    (!controls.touch && (!player.isPlaying || controls.controlsHovered));

  return {
    /** Changes all the time while the video runs. Everything else stays the same object until it changes. */
    live: { currentTime, bufferedPct, anilist },
    isAdmin: currentUser.role === 'admin', subtitleLanguage, canDownload, hasRightRail, effectiveTheaterMode,
    /** In fullscreen the page is hidden, and the room with it. */
    showsFullscreenChat: player.isFullscreen && party.inWatchParty,
    controlsVisible, isAnimeMovie, anilistThresholdPct: watchThresholds.maxResumePct, screenshot,
    controls, party, epState, stream, player, syncState, skipProgress, currentPosition, ...watchActions,
  };
}
