import type { RefObject } from 'react';
import { useCallback, useRef } from 'react';
import type { PlaybackInfo, PlaybackSubtitleTrack } from '../../api/playbackApi';
import { MediaImage } from '../../components/ui/MediaImage';
import { usePictureBox } from '../../hooks/usePictureBox';
import { useVideoElementSync } from '../../hooks/useVideoElementSync';
import { useVideoProgress } from '../../hooks/useVideoProgress';
import { useVideoStream } from '../../hooks/useVideoStream';
import { useVideoSubtitles } from '../../hooks/useVideoSubtitles';
import type { SaveProgress } from '../../hooks/useWatchProgressSync';
import type { SubtitleSize } from '../../types';
import {
  BigPlayIcon,
  LoadingSpinner,
  MIN_SHARED_HEIGHT_PX,
  NotInstalled,
  PlayError,
  SubtitleOverlay,
} from './VideoOverlayStates';

export interface VideoSourceState {
  playbackInfo: PlaybackInfo | null;
  loadingStream: boolean;
  streamError?: string | null;
  onRetryStream?: () => void;
  /** There is no file to play, which is no error. */
  notInstalled?: { title: string; onPickRelease?: () => void } | null;
  fallbackImage: string;
  selectedAudioIndex?: number;
  /** Anything but Original is converted by the server. */
  quality: string;
}

export interface VideoPlaybackState {
  isPlaying: boolean;
  controlsVisible: boolean;
  volume: number;
  muted: boolean;
  playbackRate: number;
  theaterMode: boolean;
  isFullscreen: boolean;
  /** Phones and tablets, where the controls handle taps and hold the Play button. */
  touch: boolean;
  /** Why Play is locked in a watch party, or null. */
  playLock: string | null;
  seekRequest: { sec: number; nonce: number; save?: boolean } | null;
}

export interface VideoSubtitleState {
  selectedSubtitle: PlaybackSubtitleTrack | null;
  subtitleSize: SubtitleSize;
  keepHonorifics: boolean;
  keepSoundDescriptions: boolean;
}

export interface VideoViewportCallbacks {
  onPipChange?: (inPip: boolean) => void;
  onTogglePlay: () => void;
  onToggleFullscreen: () => void;
  onTimeUpdate: (sec: number, itemId?: string) => void;
  onDurationChange: (sec: number, itemId?: string) => void;
  onBufferedChange: (pct: number, itemId?: string) => void;
  onPlayingStateChange: (playing: boolean) => void;
  /** Paused or started from outside the page, such as with media keys. */
  onViewerPause?: (paused: boolean, position: number) => void;
  /** The video got stuck loading, or can play again. */
  onLoadingChange?: (loading: boolean) => void;
  /** The loading spinner takes the place of the Play button. */
  onSpinnerChange?: (shown: boolean) => void;
  /** The video cannot go on, and a message with Try Again takes the place of the Play button. */
  onFailedChange?: (failed: boolean) => void;
  onSubtitlesFailed?: () => void;
  onEnded: (itemId?: string) => void;
  /** Saves the position in Jellyfin. */
  saveProgress: SaveProgress;
}

export interface VideoViewportRefs {
  /** Gives the page the video element, to read its exact time. */
  videoElementRef?: RefObject<HTMLVideoElement | null>;
  /** Exposes the active native player's exact position reader. */
  mpvPositionRef?: RefObject<(() => number) | null>;
  /** Exposes the PiP toggle handler to PlayerControls. */
  pipToggleRef?: RefObject<(() => void) | null>;
}

export interface VideoViewportProps {
  source: VideoSourceState;
  playback: VideoPlaybackState;
  subtitles: VideoSubtitleState;
  callbacks: VideoViewportCallbacks;
  refs?: VideoViewportRefs;
}

function useViewportState(props: VideoViewportProps) {
  const { source, playback, subtitles, callbacks, refs } = props;
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const videoElementRef = refs?.videoElementRef;
  const setVideoElement = useCallback(
    (video: HTMLVideoElement | null) => {
      videoRef.current = video;
      if (videoElementRef) videoElementRef.current = video;
    },
    [videoElementRef]
  );

  const { playbackInfo, loadingStream, selectedAudioIndex, quality } = source;
  const { isPlaying, volume, muted, playbackRate, touch, playLock, seekRequest } = playback;
  const { selectedSubtitle, keepHonorifics, keepSoundDescriptions } = subtitles;
  const {
    onPipChange, onTogglePlay, onToggleFullscreen, onPlayingStateChange, onViewerPause,
    onLoadingChange, onSpinnerChange, onFailedChange, onSubtitlesFailed,
    onTimeUpdate, onDurationChange, onBufferedChange, onEnded, saveProgress,
  } = callbacks;

  const progress = useVideoProgress({
    videoRef, playbackInfo, isPlaying, playLock, seekRequest, saveProgress,
    onPlayingStateChange, onViewerPause, onLoadingChange, onTimeUpdate, onDurationChange, onBufferedChange, onEnded,
  });
  const stream = useVideoStream({
    videoRef, playbackInfo, loadingStream, isPlaying, touch,
    buffering: progress.buffering, setBuffering: progress.setBuffering,
    selectedAudioIndex, quality, selectedSubtitle, refs: progress.refs,
    onPlayingStateChange, onLoadingChange, onSpinnerChange, onFailedChange,
  });
  const subs = useVideoSubtitles({
    selectedSubtitle, keepHonorifics, keepSoundDescriptions,
    resetKey: `${playbackInfo?.itemId ?? ''}:${playbackInfo?.mediaSourceId ?? ''}`,
    onSubtitlesFailed,
  });
  const sync = useVideoElementSync({
    videoRef, hasVideo: Boolean(playbackInfo), isPlaying, volume, muted, playbackRate,
    hlsUrl: stream.hlsUrl, shouldDirectPlay: stream.shouldDirectPlay,
    pipToggleRef: refs?.pipToggleRef, onPipChange, onTogglePlay, onToggleFullscreen, onPlayingStateChange,
  });
  const picture = usePictureBox(videoRef, Boolean(playbackInfo));

  return { setVideoElement, progress, stream, subs, sync, picture };
}

function computeOverlayFlags(
  props: VideoViewportProps,
  state: ReturnType<typeof useViewportState>
) {
  const { source, playback, subtitles } = props;
  const { progress, stream, subs, sync, picture } = state;
  const track = subtitles.selectedSubtitle;
  const trackSrc = track?.vttUrl
    ? track.vttUrl + (subs.subtitleAttempt ? `&try=${subs.subtitleAttempt}` : '')
    : undefined;
  const controlsCover = playback.touch && playback.controlsVisible && picture.viewportHeight < MIN_SHARED_HEIGHT_PX;
  const showSubs = Boolean(track) && subs.cueLines.length > 0 && !sync.inPip && !controlsCover;
  const showPlay = !playback.isPlaying && !stream.playError && !progress.buffering && !source.loadingStream && !playback.touch;
  return { track, trackSrc, showSubs, showPlay };
}

export function VideoViewport(props: VideoViewportProps) {
  const { source, playback, subtitles } = props;
  const state = useViewportState(props);
  const { setVideoElement, stream, subs, sync, picture } = state;

  if (!source.playbackInfo) {
    return (
      <EmptyVideoBackdrop
        source={source}
        playback={playback}
        onClick={sync.handleSurfaceClick}
        onDoubleClick={sync.handleSurfaceDoubleClick}
      />
    );
  }

  const { track, trackSrc, showSubs, showPlay } = computeOverlayFlags(props, state);

  return (
    <>
      <video
        ref={setVideoElement}
        playsInline
        data-pip={sync.inPip ? 'true' : undefined}
        crossOrigin="anonymous"
        poster={source.fallbackImage}
        onClick={sync.handleSurfaceClick}
        onDoubleClick={sync.handleSurfaceDoubleClick}
        {...state.progress.handlers}
        className="h-full w-full bg-black object-contain"
      >
        {track && trackSrc && (
          <track
            ref={subs.trackElRef}
            key={`${track.vttUrl} ${subs.subtitleAttempt}`}
            default
            kind="subtitles"
            src={trackSrc}
            srcLang={track.language}
            label={track.label}
          />
        )}
      </video>

      {showSubs && (
        <SubtitleOverlay
          cueLines={subs.cueLines}
          pictureWidth={picture.width}
          viewportHeight={picture.viewportHeight}
          subtitleSize={subtitles.subtitleSize}
          controlsVisible={playback.controlsVisible}
          touch={playback.touch}
        />
      )}
      {stream.showSpinner && <LoadingSpinner touch={playback.touch} />}
      {stream.playError && !source.loadingStream && <PlayError message={stream.playError} onRetry={stream.tryAgain} />}
      {showPlay && (
        <CenterPlayOverlay
          playLock={playback.playLock}
          onClick={sync.handleSurfaceClick}
          onDoubleClick={sync.handleSurfaceDoubleClick}
        />
      )}
    </>
  );
}

export function CenterPlayOverlay({
  playLock,
  onClick,
  onDoubleClick,
}: {
  playLock: string | null;
  onClick: () => void;
  onDoubleClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      aria-label={playLock || 'Play'}
      title={playLock || undefined}
      className="absolute inset-0 flex items-center justify-center"
    >
      <BigPlayIcon playLock={playLock} />
    </button>
  );
}

export function EmptyVideoBackdrop({
  source,
  playback,
  onClick,
  onDoubleClick,
}: {
  source: VideoSourceState;
  playback: VideoPlaybackState;
  onClick: () => void;
  onDoubleClick: () => void;
}) {
  const fitClass = playback.theaterMode || playback.isFullscreen ? 'object-contain' : 'object-cover';
  const dimClass = playback.isPlaying ? 'brightness-[0.84]' : 'brightness-[0.65]';
  return (
    <>
      <MediaImage
        src={source.fallbackImage}
        skeleton={false}
        className="h-full w-full bg-black"
        imgClassName={`h-full w-full transition-[opacity,filter] duration-500 ${fitClass} ${dimClass}`}
      />
      {source.streamError && !source.loadingStream ? (
        source.notInstalled ? (
          <NotInstalled {...source.notInstalled} />
        ) : (
          <PlayError message={source.streamError} onRetry={source.onRetryStream} />
        )
      ) : (
        <button
          type="button"
          onClick={onClick}
          onDoubleClick={onDoubleClick}
          aria-label={playback.isPlaying ? 'Pause' : playback.playLock || 'Play'}
          title={!playback.isPlaying && playback.playLock ? playback.playLock : undefined}
          className="absolute inset-0 flex items-center justify-center"
        >
          {!source.loadingStream && !playback.isPlaying && !playback.touch && (
            <BigPlayIcon playLock={playback.playLock} />
          )}
        </button>
      )}
      {source.loadingStream && <LoadingSpinner touch={playback.touch} />}
    </>
  );
}
