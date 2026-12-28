import { useCallback, useEffect, useRef } from 'react';
import type { ProgressReport } from '../api/playbackApi';
import { DEFAULT_WATCH_THRESHOLDS } from '../types';
import type { MediaItem, SavedRoom, UserAccount, WatchThresholds } from '../types';
import { buildAniListQuery } from '../utils/anilist';
import type { WatchProgressUpdate } from '../utils/watchProgress';
import { useAniListSync } from './useAniListSync';
import { useEscapeKey } from './useEscapeKey';
import { useFeatures } from './useFeatures';
import { usePlayer } from './usePlayer';
import { useScreenshot } from './useScreenshot';
import type { RoomPick, SyncplayController } from './useSyncplay';
import type { NotifyFn } from './useToasts';
import { useWatchActions } from './useWatchActions';
import { useWatchControls } from './useWatchControls';
import { useWatchEpisodeState } from './useWatchEpisodeState';
import { useWatchSkipAndProgress } from './useWatchSkipAndProgress';
import { useWatchStream } from './useWatchStream';
import { useWatchSyncplay } from './useWatchSyncplay';

export interface WatchControllerInput {
  item: MediaItem;
  currentUser: UserAccount;
  sync: SyncplayController;
  season?: number;
  episode?: number;
  watchThresholds?: WatchThresholds;
  subtitlesVersion?: number;
  startInMpv: boolean;
  onEpisodeChange?: (seasonNumber: number, episodeNumber: number) => void;
  onWatchProgress: (item: MediaItem, update: WatchProgressUpdate) => void;
  onSaveProgress: (item: MediaItem, report: ProgressReport) => Promise<void>;
  onUpdateProfile: (patch: Partial<UserAccount>) => void;
  onSaveRooms: (rooms: SavedRoom[]) => void;
  onNotify: NotifyFn;
}

function useBridgeRefs() {
  const inPartyRef = useRef(false);
  const setRailTabRef = useRef<(tab: 'episodes' | 'syncplay') => void>(() => {});
  const clearPickedTracksRef = useRef<() => void>(() => {});
  const resetForStreamRef = useRef<(id: string | null, itemChanged: boolean) => void>(() => {});
  const togglePlayRef = useRef<() => void>(() => {});
  const seekRef = useRef<(sec: number) => void>(() => {});
  const selectEpisodeRef = useRef<(ep: number, season?: number) => void>(() => {});
  const followPickRef = useRef<(pick: RoomPick) => void>(() => {});
  const syncRateRef = useRef<number | null>(null);
  const scrubbingRef = useRef(false);
  const isPlayingRef = useRef(false);
  const setCurrentTimeRef = useRef<(sec: number) => void>(() => {});
  const setIsPlayingRef = useRef<(playing: boolean) => void>(() => {});
  const markSyncSeekRef = useRef<(sec: number) => void>(() => {});
  return {
    inPartyRef, setRailTabRef, clearPickedTracksRef, resetForStreamRef,
    togglePlayRef, seekRef, selectEpisodeRef, followPickRef, syncRateRef,
    scrubbingRef, isPlayingRef, setCurrentTimeRef, setIsPlayingRef, markSyncSeekRef,
  };
}

function useWatchPlaybackChain(
  input: WatchControllerInput,
  controls: ReturnType<typeof useWatchControls>,
  refs: ReturnType<typeof useBridgeRefs>,
  subtitleCodes: string[]
) {
  const { item, currentUser, sync, onUpdateProfile } = input;
  const epState = useWatchEpisodeState({
    item,
    initialSeason: input.season,
    initialEpisode: input.episode,
    skipRecaps: currentUser.skipRecaps,
    onItemChanged: (hasEps) => {
      controls.resetMpvForItem();
      refs.clearPickedTracksRef.current();
      if (!refs.inPartyRef.current) refs.setRailTabRef.current(hasEps ? 'episodes' : 'syncplay');
    },
  });
  const stream = useWatchStream({
    item, currentUser, subtitleCodes,
    playableJellyfinId: epState.playableJellyfinId,
    waitingForEpisodes: epState.waitingForEpisodes,
    notInstalledTitle: epState.notInstalledTitle,
    subtitlesVersion: input.subtitlesVersion ?? 0,
    hasEpisodes: epState.hasEpisodes,
    playingSeason: epState.playingSeason,
    epNum: epState.epNum,
    episodeDurationMin: epState.currentEpisode?.durationMin,
    onStreamReset: (id, itemChanged) => refs.resetForStreamRef.current(id, itemChanged),
  });
  refs.clearPickedTracksRef.current = stream.clearPickedTracks;

  const player = usePlayer({
    item, currentUser, durationSec: stream.durationSec, initialTimeSec: stream.startSec,
    episodeKey: epState.hasEpisodes ? `${item.id}:${epState.playingSeason}:${epState.epNum}` : item.id,
    syncRate: currentUser.syncplayEnabled && sync.connected ? refs.syncRateRef.current : null,
    playerRef: controls.playerRef,
    onKeyboardSeek: (sec) => refs.seekRef.current(sec),
    onKeyboardTogglePlay: () => refs.togglePlayRef.current(),
    onUpdateProfile,
  });
  const hasRightRail =
    epState.hasEpisodes || epState.waitingForEpisodes || (currentUser.syncplayEnabled && (sync.connected || sync.connecting));
  return { epState, stream, player, hasRightRail, effectiveTheaterMode: !hasRightRail || player.theaterMode };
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
      (isAnimeMovie || Boolean(epState.currentEpisode && !epState.currentEpisode.unnumbered)),
    query: buildAniListQuery(item, epState.seasonGroups, epState.playingSeason, epState.currentEpisode?.number ?? 1),
    autoSync: currentUser.anilistAutoSync,
    thresholdPct,
    watchedPct,
    onNotify,
    onDisconnected: () => {
      onUpdateProfile({ anilistConnected: false, anilistUsername: undefined });
      onNotify('AniList Disconnected', 'Connect it again in Settings', 'warning');
    },
  });
  return { isAnimeMovie, anilist };
}

export function useWatchController(input: WatchControllerInput) {
  const { item, currentUser, sync } = input;
  const watchThresholds = input.watchThresholds ?? DEFAULT_WATCH_THRESHOLDS;
  const { subtitleLanguage, canDownload } = useFeatures();
  const controls = useWatchControls(input.startInMpv);
  const screenshot = useScreenshot(controls.playerRef, controls.touch);
  const refs = useBridgeRefs();
  const chain = useWatchPlaybackChain(input, controls, refs, subtitleLanguage.codes);
  const { epState, stream, player, hasRightRail, effectiveTheaterMode } = chain;

  const playerTime = player.currentTime;
  const currentPosition = useCallback(() => {
    if (controls.mpvPositionRef.current) return controls.mpvPositionRef.current();
    const video = controls.videoElementRef.current;
    return video && video.readyState >= 1 ? video.currentTime : playerTime;
  }, [controls.mpvPositionRef, controls.videoElementRef, playerTime]);
  const currentPositionRef = useRef(currentPosition);
  currentPositionRef.current = currentPosition;
  refs.isPlayingRef.current = player.isPlaying;
  refs.setCurrentTimeRef.current = player.setCurrentTime;
  refs.setIsPlayingRef.current = player.setIsPlaying;

  const syncState = useWatchSyncplay({
    item, currentUser, sync, currentEpisode: epState.currentEpisode, playingSeason: epState.playingSeason,
    hasEpisodes: epState.hasEpisodes, durationSec: stream.durationSec, isPlaying: player.isPlaying,
    isFullscreen: player.isFullscreen, effectiveTheaterMode, oneColumn: controls.oneColumn, inMpv: controls.inMpv,
    currentPositionRef, scrubbingRef: refs.scrubbingRef, isPlayingRef: refs.isPlayingRef,
    setCurrentTimeRef: refs.setCurrentTimeRef, setIsPlayingRef: refs.setIsPlayingRef,
    onSyncCommandSeek: (sec) => refs.markSyncSeekRef.current(sec), followPickRef: refs.followPickRef,
  });
  refs.inPartyRef.current = syncState.inPartyRef.current;
  refs.setRailTabRef.current = syncState.setRailTab;
  refs.syncRateRef.current = syncState.inWatchParty ? syncState.syncRate : null;
  useEscapeKey(syncState.fsChatOpen, () => syncState.setFsChatOpen(false));

  const skipProgress = useWatchSkipAndProgress({
    item, currentEpisode: epState.currentEpisode, playingSeason: epState.playingSeason,
    currentEffectiveSeason: epState.currentEffectiveSeason, playableJellyfinId: epState.playableJellyfinId,
    chosenInfo: stream.chosenInfo, loadingStream: stream.loadingStream, durationSec: stream.durationSec,
    watchThresholds, inWatchParty: syncState.inWatchParty, touch: controls.touch, isPlaying: player.isPlaying,
    currentTime: player.currentTime, playbackRate: player.playbackRate, autoSkipSegments: player.autoSkipSegments,
    skipRecaps: player.skipRecaps, autoNext: player.autoNext, nextEpObj: epState.nextEpObj,
    missingEp: epState.missingEp, continueEp: epState.continueEp, endsRewatch: epState.endsRewatch,
    setCurrentTime: player.setCurrentTime, setIsPlaying: player.setIsPlaying, scrubbingRef: refs.scrubbingRef,
    currentPositionRef, sendSyncAction: sync.sendAction,
    onSelectEpisode: (ep, s) => refs.selectEpisodeRef.current(ep, s),
    onWatchProgress: input.onWatchProgress, onSaveProgress: input.onSaveProgress, onNotify: input.onNotify,
  });
  refs.resetForStreamRef.current = skipProgress.resetForStream;
  refs.markSyncSeekRef.current = skipProgress.markSyncCommandSeek;

  const watchActions = useWatchActions({
    item, currentEpisode: epState.currentEpisode, playingSeason: epState.playingSeason,
    durationSec: stream.durationSec, isPlaying: player.isPlaying, setCurrentTime: player.setCurrentTime,
    setIsPlaying: player.setIsPlaying, setPlayingSeason: epState.setPlayingSeason,
    setBrowsingSeason: epState.setBrowsingSeason, setEpNum: epState.setEpNum, sync,
    playLock: syncState.playLock, progressDirtyRef: skipProgress.progressDirtyRef,
    userChoseWebRef: controls.userChoseWebRef, setInMpv: controls.setInMpv,
    flushDirtyProgress: skipProgress.flushDirtyProgress, triggerSeek: skipProgress.triggerSeek,
    currentPosition, showNote: screenshot.show, onEpisodeChange: input.onEpisodeChange,
    onWatchProgress: input.onWatchProgress, followPickRef: refs.followPickRef,
  });
  refs.selectEpisodeRef.current = watchActions.selectEpisode;
  refs.togglePlayRef.current = watchActions.handleTogglePlay;
  refs.seekRef.current = skipProgress.handleSeek;

  const { syncPlayingVisibility } = controls;
  useEffect(() => syncPlayingVisibility(player.isPlaying), [player.isPlaying, syncPlayingVisibility]);
  const { isAnimeMovie, anilist } = useWatchAniListBridge(input, epState, skipProgress.watchedPct, watchThresholds.maxResumePct);
  const controlsVisible =
    controls.inMpv || Boolean(controls.openMenu) || controls.mouseActive || skipProgress.isScrubbing ||
    (!controls.touch && (!player.isPlaying || controls.controlsHovered));

  return {
    isAdmin: currentUser.role === 'admin', subtitleLanguage, canDownload, hasRightRail, effectiveTheaterMode,
    controlsVisible, isAnimeMovie, anilistThresholdPct: watchThresholds.maxResumePct, anilist, screenshot,
    controls, epState, stream, player, syncState, skipProgress, currentPosition, ...watchActions,
  };
}
