import { supportsPipToggle } from '../../hooks/useFullscreenContainer';
import type { MpvScreenOptions } from '../../hooks/useMpvScreen';
import type { SyncplayController } from '../../hooks/useSyncplay';
import type { useWatchController } from '../../hooks/useWatchController';
import type { MediaItem, UserAccount } from '../../types';
import {
  episodeTitle,
  formatEpisodeLabel,
  hasSeveralSeasons,
  isMovieFormat,
  shownNumber,
} from '../../utils/format';
import { isLegacyMpvError, mpvTracks, resolveMpvStartSec } from '../../utils/mpvSync';
import { shouldAcceptMediaEvent } from '../../utils/playbackHelpers';
import { screenshotFileName } from '../../utils/screenshot';
import { AniListPanel } from './AniListPanel';
import type {
  PlayerChromeState,
  PlayerControlsExtras,
  PlayerMenusConfig,
  PlayerPlaybackControlsState,
  PlayerTimelineState,
} from './PlayerControls';
import type {
  VideoPlaybackState,
  VideoSourceState,
  VideoSubtitleState,
  VideoViewportCallbacks,
} from './VideoViewport';
import type { WatchExternalPlayerProps, WatchViewActions } from './WatchView';

export type WatchController = ReturnType<typeof useWatchController>;

export interface WatchViewportBuilderInput {
  item: MediaItem;
  currentUser: UserAccount;
  sync: SyncplayController;
  controller: WatchController;
  externalPlayer: WatchExternalPlayerProps;
  actions: WatchViewActions;
}

export function buildMpvOptions(p: WatchViewportBuilderInput): MpvScreenOptions {
  const { item, currentUser, sync, controller: c, externalPlayer, actions } = p;
  const { epState, stream, player, syncState, skipProgress, controls } = c;
  const pickedSub = stream.pickedTracksRef.current.subtitle;
  const guard = () =>
    shouldAcceptMediaEvent(stream.playableJellyfinIdRef.current, stream.loadedIdRef.current);

  return {
    itemId: stream.chosenInfo && epState.playableJellyfinId ? epState.playableJellyfinId : null,
    mediaSourceId: stream.chosenInfo?.mediaSourceId,
    title: syncState.syncFileName,
    startSec: resolveMpvStartSec(
      skipProgress.progressDirtyRef.current,
      player.currentTime,
      stream.chosenInfo?.resumeSec ?? stream.startSec
    ),
    durationSec: stream.durationSec,
    tracks: stream.chosenInfo && mpvTracks(stream.chosenInfo, stream.selectedAudioIdx, stream.selectedSubIdx),
    inRoom: sync.connected,
    isAnime: item.category === 'anime',
    subtitlesOff: pickedSub === undefined ? currentUser.preferredSubs === 'off' : pickedSub === 'off',
    subtitleLanguages: c.subtitleLanguage.codes.join(','),
    isPlaying: player.isPlaying,
    playbackRate: player.playbackRate,
    roomSpeed: syncState.inWatchParty ? syncState.syncRate : null,
    seekRequest: skipProgress.seekRequest,
    messages: syncState.mpvPopups,
    positionRef: controls.mpvPositionRef,
    saveProgress: skipProgress.saveProgress,
    onTime: (sec) => {
      if (!guard()) return;
      skipProgress.progressDirtyRef.current = true;
      player.setCurrentTime(sec);
    },
    onViewerPause: (paused, position) => {
      if (!paused && syncState.playLock) return syncState.playLock;
      player.setIsPlaying(!paused);
      sync.sendAction(position, paused, false);
      return null;
    },
    onViewerSeek: (position) => {
      player.setCurrentTime(position);
      sync.sendAction(position, !player.isPlaying, true);
    },
    onLoading: sync.reportLoading,
    onEnded: () => {
      if (guard()) skipProgress.handleEnded();
    },
    onClosed: c.leaveMpv,
    onLost: (message) => {
      c.leaveMpv();
      player.setIsPlaying(false);
      actions.onNotify('MPV Stopped', message, 'warning');
    },
    onFailed: (message) => {
      c.leaveMpv();
      player.setIsPlaying(false);
      if (isLegacyMpvError(message)) {
        externalPlayer.onLaunchExternalMpv(
          item,
          epState.currentEpisode?.number,
          epState.playingSeason,
          c.currentPosition()
        );
        return;
      }
      actions.onNotify('Could Not Open MPV', message, 'warning');
    },
  };
}

export function buildVideoViewportProps(p: WatchViewportBuilderInput): {
  source: VideoSourceState;
  playback: VideoPlaybackState;
  subtitles: VideoSubtitleState;
  callbacks: VideoViewportCallbacks;
} {
  const { item, currentUser, sync, controller: c, actions } = p;
  const { epState, stream, player, syncState, skipProgress, controls } = c;
  const guard = (eventItemId?: string) =>
    shouldAcceptMediaEvent(stream.playableJellyfinIdRef.current, stream.loadedIdRef.current, eventItemId);
  const canPickRelease = c.isAdmin && c.canDownload(item.format);
  const onPickRelease = canPickRelease
    ? () => (epState.hasEpisodes ? actions.onOpenReleases(item, epState.playingSeason, epState.epNum) : actions.onOpenReleases(item))
    : undefined;
  const notInstalled =
    epState.playableJellyfinId || epState.waitingForEpisodes ? null : { title: epState.notInstalledTitle, onPickRelease };

  return {
    source: {
      playbackInfo: stream.playbackInfo, loadingStream: stream.loadingStream,
      streamError: stream.streamError, onRetryStream: stream.retryStream, notInstalled,
      fallbackImage: epState.currentEpisode?.still || item.backdrop,
      selectedAudioIndex: stream.selectedAudioIdx, quality: stream.quality,
    },
    playback: {
      isPlaying: player.isPlaying, controlsVisible: c.controlsVisible,
      volume: controls.touch ? 100 : player.volume, muted: player.muted,
      playbackRate: player.playbackRate, theaterMode: c.effectiveTheaterMode,
      isFullscreen: player.isFullscreen, touch: controls.touch, playLock: syncState.playLock,
      // Not for the last episode, which is shown until the chosen one has loaded
      seekRequest: stream.chosenInfo ? skipProgress.seekRequest : null,
    },
    subtitles: {
      selectedSubtitle: stream.selectedSubtitleObj, subtitleSize: currentUser.subtitleSize,
      keepHonorifics: currentUser.subtitleHonorifics, keepSoundDescriptions: currentUser.subtitleSoundDescriptions,
    },
    callbacks: {
      saveProgress: skipProgress.saveProgress, onPipChange: controls.setInPip,
      onTogglePlay: c.handleTogglePlay, onToggleFullscreen: player.toggleFullscreen,
      onTimeUpdate: (sec, id) => {
        if (!guard(id) || (controls.touch && skipProgress.scrubbingRef.current)) return;
        skipProgress.progressDirtyRef.current = true;
        player.setCurrentTime(sec);
      },
      onDurationChange: (sec, id) => { if (guard(id)) stream.setLiveDurationSec(sec); },
      onBufferedChange: (pct, id) => { if (guard(id)) stream.setBufferedPct(pct); },
      onPlayingStateChange: player.setIsPlaying, onLoadingChange: sync.reportLoading,
      onSpinnerChange: controls.setSpinnerShown, onFailedChange: controls.setVideoFailed,
      onSubtitlesFailed: () => c.screenshot.show('Could Not Load the Subtitles', true),
      onEnded: (id) => { if (guard(id)) skipProgress.handleEnded(); },
    },
  };
}

function buildMenusConfig(p: WatchViewportBuilderInput): PlayerMenusConfig {
  const { item, currentUser, controller: c, actions } = p;
  const { epState, stream, player, syncState, controls } = c;
  const { subtitleSize, subtitleHonorifics, subtitleSoundDescriptions } = currentUser;
  const onManage =
    c.isAdmin && actions.onManageSubtitles
      ? () => actions.onManageSubtitles?.(item, isMovieFormat(item.format) ? undefined : { season: epState.playingSeason, episode: epState.epNum })
      : undefined;

  return {
    openMenu: controls.openMenu,
    onToggleMenu: controls.setOpenMenu,
    areTracksLoading: stream.loadingStream && !stream.playbackInfo,
    subtitles: {
      options: stream.subOptions, track: stream.activeSubId,
      size: subtitleSize, keepHonorifics: subtitleHonorifics, keepSoundDescriptions: subtitleSoundDescriptions,
      onSelect: stream.selectSub,
      onSelectSize: (next) => actions.onUpdateProfile({ subtitleSize: next }),
      onToggleHonorifics: (next) => actions.onUpdateProfile({ subtitleHonorifics: next }),
      onToggleSoundDescriptions: (next) => actions.onUpdateProfile({ subtitleSoundDescriptions: next }),
      onManage,
    },
    audio: { options: stream.audioOptions, track: stream.activeAudioId, onSelect: stream.selectAudio },
    settings: {
      qualities: stream.playbackInfo?.qualities, quality: stream.quality,
      speedIdx: player.speedIdx, speedLocked: syncState.inWatchParty,
      autoSkipSegments: player.autoSkipSegments, skipRecaps: player.skipRecaps, autoNext: player.autoNext,
      onSelectQuality: stream.selectQuality, onSelectSpeedIdx: player.setSpeedIdx,
      onToggleAutoSkipSegments: player.toggleAutoSkipSegments,
      onToggleSkipRecaps: player.toggleSkipRecaps, onToggleAutoNext: player.toggleAutoNext,
    },
  };
}

function buildChromeState(p: WatchViewportBuilderInput): PlayerChromeState {
  const { item, currentUser, sync, controller: c } = p;
  const { epState, stream, player, syncState, controls } = c;
  const { currentEpisode } = epState;
  return {
    visible: c.controlsVisible, inMpv: controls.inMpv, theaterMode: c.effectiveTheaterMode,
    canToggleTheater: c.hasRightRail && !player.isFullscreen,
    canPip: !controls.touch && !controls.inMpv && Boolean(stream.playbackInfo) && supportsPipToggle(),
    inPip: controls.inPip, onTogglePip: () => controls.pipToggleRef.current?.(),
    isFullscreen: player.isFullscreen,
    showFullscreenChat: player.isFullscreen && currentUser.syncplayEnabled && sync.connected,
    fullscreenChatOpen: syncState.fsChatOpen, hasUnreadChat: syncState.hasUnreadChat,
    onToggleFullscreenChat: () => syncState.setFsChatOpen((v) => !v),
    onToggleTheater: () => player.setTheaterMode((v) => !v),
    onToggleFullscreen: player.toggleFullscreen,
    onControlsHoverChange: controls.setControlsHovered,
    onScreenshot: () =>
      void c.screenshot.takeScreenshot(
        screenshotFileName(
          item.title,
          player.currentTime,
          currentEpisode
            ? {
                season: epState.playingSeason,
                number: shownNumber(item, currentEpisode.number, epState.playingSeason),
                multiSeason: hasSeveralSeasons(item, epState.playingSeason),
              }
            : undefined
        )
      ),
  };
}

export function buildControlsProps(p: WatchViewportBuilderInput): {
  timeline: PlayerTimelineState;
  playback: PlayerPlaybackControlsState;
  menus: PlayerMenusConfig;
  chrome: PlayerChromeState;
  extras: PlayerControlsExtras;
} {
  const { item, currentUser, controller: c, actions } = p;
  const { epState, stream, player, syncState, skipProgress, controls } = c;
  const { prevEpObj, nextEpObj, currentEpisode } = epState;
  const chosenInfo = stream.chosenInfo;
  const epPager = prevEpObj || nextEpObj
    ? {
        onPrevious: prevEpObj ? () => c.selectEpisode(prevEpObj.number, prevEpObj.season ?? 1) : undefined,
        onNext: nextEpObj ? () => c.selectEpisode(nextEpObj.number, nextEpObj.season ?? 1) : undefined,
      }
    : null;
  const aniList = item.category === 'anime' && currentUser.anilistConnected && (
    <AniListPanel
      sync={c.anilist} title={item.title} isMovie={c.isAnimeMovie}
      autoSync={currentUser.anilistAutoSync} thresholdPct={c.anilistThresholdPct}
      open={controls.openMenu === 'anilist'} onToggle={(open) => controls.setOpenMenu(open ? 'anilist' : null)}
    />
  );
  const touch = controls.touch && !controls.inMpv
    ? {
        title: item.title, subtitle: currentEpisode && episodeTitle(item, currentEpisode),
        loading: controls.spinnerShown, onBack: actions.onBackToDetail,
        failed: (Boolean(stream.streamError) || controls.videoFailed) && !stream.loadingStream,
        scrubbing: skipProgress.isScrubbing, onPreviousEpisode: epPager?.onPrevious, onNextEpisode: epPager?.onNext,
        onToggleControls: () => (c.controlsVisible ? controls.setMouseActive(false) : controls.bumpControlsVisibility()),
        onActivity: controls.bumpControlsVisibility, onHold: player.setBoosted,
      }
    : null;

  return {
    timeline: {
      currentTime: player.currentTime, durationSec: stream.durationSec, bufferedPct: stream.bufferedPct,
      recapStart: chosenInfo?.recap?.startSec, recapEnd: chosenInfo?.recap?.endSec,
      introStart: chosenInfo?.intro?.startSec, introEnd: chosenInfo?.intro?.endSec,
      outroStart: chosenInfo?.outro?.startSec, outroEnd: chosenInfo?.outro?.endSec,
      trickplay: stream.playbackInfo?.trickplay, showSeekThumbnails: currentUser.seekThumbnails,
      onSeekSec: skipProgress.handleSeek, onScrubSec: skipProgress.handleScrub,
    },
    playback: {
      isPlaying: player.isPlaying, playLock: syncState.playLock, volume: player.volume, muted: player.muted,
      onTogglePlay: c.handleTogglePlay,
      onSkipDelta: (d) =>
        skipProgress.handleSeek(Math.max(0, stream.durationSec > 0 ? Math.min(stream.durationSec, player.currentTime + d) : player.currentTime + d)),
      onToggleMute: () => player.setMuted((m) => !m), onChangeVolume: player.setVolumeSafe,
    },
    menus: buildMenusConfig(p),
    chrome: buildChromeState(p),
    extras: {
      aniList, skipAction: skipProgress.skipAction, pager: player.isFullscreen ? epPager : null,
      nowPlaying: { title: item.title, details: currentEpisode && [formatEpisodeLabel(item, currentEpisode), episodeTitle(item, currentEpisode)] },
      touch,
    },
  };
}
