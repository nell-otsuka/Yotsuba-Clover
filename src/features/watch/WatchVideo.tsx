import { getNativePlayer } from '../../utils/nativePlayer';
import { NativeVideoViewport } from './NativeVideoViewport';
import { VideoViewport } from './VideoViewport';
import type { WatchPlayer } from './WatchPlayerContext';
import { useWatchPlayer } from './WatchPlayerContext';

/** Set when there is no file to play. Admins can pick a release right there. */
function getNotInstalled({ item, isAdmin, canDownload, epState, actions }: WatchPlayer) {
  if (epState.playableJellyfinId || epState.waitingForEpisodes) return null;
  const { hasEpisodes, playingSeason, epNum, notInstalledTitle } = epState;
  const onPickRelease = () =>
    hasEpisodes ? actions.onOpenReleases(item, playingSeason, epNum) : actions.onOpenReleases(item);
  return {
    title: notInstalledTitle,
    onPickRelease: isAdmin && canDownload(item.format) ? onPickRelease : undefined,
  };
}

/** The video in the page, joined with the player around it. */
export function WatchVideo() {
  const watch = useWatchPlayer();
  const { item, currentUser, sync, controls, epState, stream, player, skipProgress, party } = watch;
  const { acceptsEvent } = stream;
  const nativePlayer = getNativePlayer();
  const sharedProps = {
    source: {
      playbackInfo: stream.playbackInfo,
      loadingStream: stream.loadingStream,
      streamError: stream.streamError,
      onRetryStream: stream.retryStream,
      notInstalled: getNotInstalled(watch),
      fallbackImage: epState.currentEpisode?.still || item.backdrop,
      selectedAudioIndex: stream.selectedAudioIdx,
      quality: stream.quality,
    },
    playback: {
      isPlaying: player.isPlaying,
      controlsVisible: watch.controlsVisible,
      volume: controls.touch ? 100 : player.volume,
      muted: player.muted,
      playbackRate: player.playbackRate,
      theaterMode: watch.effectiveTheaterMode,
      isFullscreen: player.isFullscreen,
      touch: controls.touch,
      playLock: party.playLock,
      // Not for the last episode, which is shown until the chosen one has loaded
      seekRequest: stream.chosenInfo ? skipProgress.seekRequest : null,
    },
    subtitles: {
      selectedSubtitle: stream.selectedSubtitleObj,
      subtitleSize: currentUser.subtitleSize,
      keepHonorifics: currentUser.subtitleHonorifics,
      keepSoundDescriptions: currentUser.subtitleSoundDescriptions,
    },
    callbacks: {
      saveProgress: skipProgress.saveProgress,
      onPipChange: controls.setInPip,
      onTogglePlay: watch.handleTogglePlay,
      onToggleFullscreen: player.toggleFullscreen,
      onTimeUpdate: (sec: number, id?: string) => {
        if (!acceptsEvent(id) || (controls.touch && skipProgress.scrubbingRef.current)) return;
        skipProgress.progressDirtyRef.current = true;
        player.setCurrentTime(sec);
      },
      onDurationChange: (sec: number, id?: string) => {
        if (acceptsEvent(id)) stream.setLiveDurationSec(sec);
      },
      onBufferedChange: (pct: number, id?: string) => {
        if (acceptsEvent(id)) stream.setBufferedPct(pct);
      },
      onPlayingStateChange: player.setIsPlaying,
      onViewerPause: (paused: boolean, position: number) => sync.sendAction(position, paused, false),
      onLoadingChange: sync.reportLoading,
      onSpinnerChange: controls.setSpinnerShown,
      onFailedChange: controls.setVideoFailed,
      onSubtitlesFailed: () => watch.screenshot.show('Could Not Load the Subtitles', true),
      onEnded: (id?: string) => {
        if (acceptsEvent(id)) skipProgress.handleEnded();
      },
    },
    refs: {
      videoElementRef: controls.videoElementRef,
      mpvPositionRef: controls.mpvPositionRef,
      pipToggleRef: controls.pipToggleRef,
    },
  };

  if (nativePlayer) {
    return (
      <NativeVideoViewport
        {...sharedProps}
        bridge={nativePlayer}
        isAnime={item.category === 'anime'}
        subtitleLanguages={watch.subtitleLanguage.codes.join(',')}
      />
    );
  }

  return <VideoViewport {...sharedProps} />;
}
