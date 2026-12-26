import { RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import { AlertCircle, Loader2, Lock, Play, RefreshCw } from 'lucide-react';
import {
  browserSupportsHevc,
  buildHlsUrlWithAudio,
  canDirectPlayInBrowser,
  PlaybackInfo,
  PlaybackSubtitleTrack,
  ProgressReport,
} from '../../api/playbackApi';
import { MIN_RESUME_SEC } from '../../utils/skipSegments';
import { cleanCueText, hideSoundDescriptions, subtitleFontPx } from '../../utils/subtitles';
import { ORIGINAL_QUALITY } from '../../utils/videoQuality';
import { usePictureBox } from '../../hooks/usePictureBox';
import { MediaImage } from '../../components/ui/MediaImage';
import { SubtitleSize } from '../../types';

/** Subtitles stay above the player controls while they are shown. */
const CONTROLS_CLEARANCE_PX = 80;
const TOUCH_CONTROLS_CLEARANCE_PX = 84;
/** Below this the touch controls fill the picture, so subtitles make way for them. */
const MIN_SHARED_HEIGHT_PX = 320;

/** Returns true when playback progress should be flushed on pause, pagehide, or teardown. */
// eslint-disable-next-line react-refresh/only-export-components
export function shouldFlushProgress(state: {
  positionSec: number;
  playbackStarted: boolean;
  explicitSeek: boolean;
  stoppedReported: boolean;
}): boolean {
  if (state.stoppedReported) return false;
  return state.positionSec > 1 || state.playbackStarted || state.explicitSeek;
}

/** Plays, or shows Play again when the browser refuses. Changing the source also ends a play
 *  request (AbortError), but the new source goes on playing by itself. */
function startPlaying(video: HTMLVideoElement, onPlayingStateChange: (playing: boolean) => void) {
  video.play().catch((err: unknown) => {
    if (!(err instanceof DOMException && err.name === 'AbortError')) onPlayingStateChange(false);
  });
}

interface VideoViewportProps {
  playbackInfo: PlaybackInfo | null;
  loadingStream: boolean;
  streamError?: string | null;
  onRetryStream?: () => void;
  fallbackImage: string;
  isPlaying: boolean;
  controlsVisible: boolean;
  volume: number;
  muted: boolean;
  playbackRate: number;
  theaterMode: boolean;
  isFullscreen: boolean;
  selectedAudioIndex?: number;
  /** Phones and tablets, where the controls handle taps and hold the Play button. */
  touch: boolean;
  /** Anything but Original is converted by the server. */
  quality: string;
  selectedSubtitle: PlaybackSubtitleTrack | null;
  subtitleSize: SubtitleSize;
  keepHonorifics: boolean;
  keepSoundDescriptions: boolean;
  seekRequest: { sec: number; nonce: number; save?: boolean } | null;
  /** Gives the page the video element, to read its exact time. */
  videoElementRef?: RefObject<HTMLVideoElement | null>;
  /** Exposes the PiP toggle handler to PlayerControls. */
  pipToggleRef?: RefObject<(() => void) | null>;
  /** Notifies WatchView when PiP state changes. */
  onPipChange?: (inPip: boolean) => void;
  onTogglePlay: () => void;
  /** Why Play is locked in a watch party, or null. */
  playLock: string | null;
  onToggleFullscreen: () => void;
  onTimeUpdate: (sec: number, itemId?: string) => void;
  onDurationChange: (sec: number, itemId?: string) => void;
  onBufferedChange: (pct: number, itemId?: string) => void;
  onPlayingStateChange: (playing: boolean) => void;
  /** The video got stuck loading, or can play again. */
  onLoadingChange?: (loading: boolean) => void;
  /** The loading spinner takes the place of the Play button. */
  onSpinnerChange?: (shown: boolean) => void;
  onEnded: (itemId?: string) => void;
  /** Saves the position in Jellyfin. */
  saveProgress: (report: ProgressReport) => Promise<void>;
}

export function VideoViewport({
  playbackInfo,
  loadingStream,
  streamError = null,
  onRetryStream,
  fallbackImage,
  isPlaying,
  controlsVisible,
  volume,
  muted,
  playbackRate,
  theaterMode,
  isFullscreen,
  selectedAudioIndex,
  touch,
  quality,
  selectedSubtitle,
  subtitleSize,
  keepHonorifics,
  keepSoundDescriptions,
  seekRequest,
  onTogglePlay,
  playLock,
  onToggleFullscreen,
  onTimeUpdate,
  onDurationChange,
  onBufferedChange,
  onPlayingStateChange,
  onLoadingChange,
  onSpinnerChange,
  onEnded,
  saveProgress,
  videoElementRef,
  pipToggleRef,
  onPipChange,
}: VideoViewportProps) {
  const saveProgressRef = useRef(saveProgress);
  saveProgressRef.current = saveProgress;
  const onPipChangeRef = useRef(onPipChange);
  onPipChangeRef.current = onPipChange;
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [inPip, setInPip] = useState(false);
  const setVideoElement = useCallback(
    (video: HTMLVideoElement | null) => {
      videoRef.current = video;
      if (videoElementRef) videoElementRef.current = video;
    },
    [videoElementRef]
  );
  const trackElRef = useRef<HTMLTrackElement | null>(null);
  const clickTimerRef = useRef<number | null>(null);
  const lastTimeRef = useRef(0);
  const playbackStartedRef = useRef(false);
  const explicitSeekRef = useRef(false);
  const stoppedReportedRef = useRef(false);
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const resumeAppliedRef = useRef(false);
  const appliedSeekNonceRef = useRef<number | null>(seekRequest?.nonce ?? null);
  const pendingSeekRef = useRef<number | null>(null);
  const initialSeekSecRef = useRef<number | null>(seekRequest?.sec ?? null);
  const [buffering, setBuffering] = useState(false);
  // A paused video on a phone can stay unloaded until Play is pressed, so Play must be there
  const showSpinner =
    loadingStream || (Boolean(playbackInfo) && buffering && (isPlaying || !touch));
  useEffect(() => onSpinnerChange?.(showSpinner), [showSpinner, onSpinnerChange]);
  const [forceHls, setForceHls] = useState(false);
  const [disableHevcHls, setDisableHevcHls] = useState(false);
  const [cueTexts, setCueTexts] = useState<string[]>([]);
  const picture = usePictureBox(videoRef, Boolean(playbackInfo));
  const isSdh = Boolean(selectedSubtitle?.isSdh);
  const cueLines = useMemo(() => {
    const lines: string[] = [];
    for (const raw of cueTexts) {
      const text = cleanCueText(raw, keepHonorifics);
      const line = keepSoundDescriptions ? text : hideSoundDescriptions(text, isSdh);
      if (line && !lines.includes(line)) lines.push(line);
    }
    return lines;
  }, [cueTexts, keepHonorifics, keepSoundDescriptions, isSdh]);

  const hevcOk = !disableHevcHls && browserSupportsHevc(playbackInfo?.videoBitDepth || 8);

  const shouldDirectPlay =
    Boolean(playbackInfo) &&
    !forceHls &&
    quality === ORIGINAL_QUALITY &&
    canDirectPlayInBrowser(playbackInfo!, selectedAudioIndex, hevcOk);

  const hlsUrl = playbackInfo
    ? buildHlsUrlWithAudio(playbackInfo.hlsBaseUrl, selectedAudioIndex, hevcOk, quality)
    : null;

  // Reset per-item flags
  useEffect(() => {
    resumeAppliedRef.current = false;
    lastTimeRef.current = 0;
    playbackStartedRef.current = false;
    explicitSeekRef.current = false;
    stoppedReportedRef.current = false;
    pendingSeekRef.current = null;
    setForceHls(false);
    setDisableHevcHls(false);
    setCueTexts([]);
  }, [playbackInfo?.itemId, playbackInfo?.mediaSourceId]);

  useEffect(() => {
    return () => {
      if (clickTimerRef.current !== null) window.clearTimeout(clickTimerRef.current);
    };
  }, []);

  // Single-click = play/pause, Double-click = fullscreen (zero pause flash!)
  const handleSurfaceClick = () => {
    if (clickTimerRef.current !== null) {
      window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
      return;
    }
    clickTimerRef.current = window.setTimeout(() => {
      clickTimerRef.current = null;
      onTogglePlay();
    }, 200);
  };

  const handleSurfaceDoubleClick = () => {
    if (clickTimerRef.current !== null) {
      window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
    }
    onToggleFullscreen();
  };

  // Attach Direct Play first (instant ~200ms) or fast fMP4 HLS fallback
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !playbackInfo || !hlsUrl) return;

    const initialSeek = initialSeekSecRef.current;
    initialSeekSecRef.current = null;
    const resumePosition = resumeAppliedRef.current
      ? lastTimeRef.current
      : (initialSeek ?? playbackInfo.resumeSec ?? 0);
    resumeAppliedRef.current = true;
    lastTimeRef.current = resumePosition;

    let hls: Hls | null = null;
    setBuffering(true);

    const applyResumeAndPlay = () => {
      setBuffering(false);
      const targetPos = pendingSeekRef.current ?? resumePosition;
      pendingSeekRef.current = null;
      if (targetPos > MIN_RESUME_SEC) {
        if (!Number.isFinite(video.duration) || targetPos < video.duration - 5) {
          video.currentTime = targetPos;
        }
      }
      if (isPlayingRef.current) {
        startPlaying(video, onPlayingStateChange);
      }
    };

    if (shouldDirectPlay) {
      const handleDirectError = () => setForceHls(true);
      video.src = playbackInfo.directUrl;
      video.addEventListener('loadedmetadata', applyResumeAndPlay, { once: true });
      video.addEventListener('error', handleDirectError, { once: true });

      return () => {
        video.removeEventListener('loadedmetadata', applyResumeAndPlay);
        video.removeEventListener('error', handleDirectError);
        video.removeAttribute('src');
        video.load();
      };
    }

    if (Hls.isSupported()) {
      hls = new Hls({
        enableWorker: true,
        startPosition: resumePosition > MIN_RESUME_SEC ? resumePosition : -1,
        maxBufferLength: 30,
        backBufferLength: 30,
      });
      hls.loadSource(hlsUrl);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        setBuffering(false);
        if (pendingSeekRef.current !== null) {
          video.currentTime = pendingSeekRef.current;
          pendingSeekRef.current = null;
        }
        if (isPlayingRef.current) {
          startPlaying(video, onPlayingStateChange);
        }
      });
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (!data.fatal) return;
        if (
          data.details === Hls.ErrorDetails.MANIFEST_INCOMPATIBLE_CODECS_ERROR &&
          !disableHevcHls
        ) {
          hls?.destroy();
          hls = null;
          setDisableHevcHls(true);
          return;
        }
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          hls?.startLoad();
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          hls?.recoverMediaError();
        } else {
          hls?.destroy();
          hls = null;
          video.src = playbackInfo.directUrl;
          video.addEventListener('loadedmetadata', applyResumeAndPlay, { once: true });
        }
      });
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = hlsUrl;
      video.addEventListener('loadedmetadata', applyResumeAndPlay, { once: true });
    } else {
      video.src = playbackInfo.directUrl;
      video.addEventListener('loadedmetadata', applyResumeAndPlay, { once: true });
    }

    return () => {
      video.removeEventListener('loadedmetadata', applyResumeAndPlay);
      if (hls) hls.destroy();
      video.removeAttribute('src');
      video.load();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playbackInfo?.itemId, hlsUrl, shouldDirectPlay]);

  // Unified custom subtitle cue listener; track stays 'showing' so browser PiP (Firefox, Safari)
  // detects and renders subtitles while main-page video::cue is hidden via CSS.
  useEffect(() => {
    setCueTexts([]);
    const trackEl = trackElRef.current;
    if (!trackEl || !selectedSubtitle) return;

    const track = trackEl.track;
    track.mode = 'showing';

    const onCueChange = () => {
      const active = track.activeCues;
      if (!active || active.length === 0) {
        setCueTexts([]);
        return;
      }
      const texts: string[] = [];
      for (let i = 0; i < active.length; i++) {
        texts.push((active[i] as VTTCue).text || '');
      }
      setCueTexts(texts);
    };

    track.addEventListener('cuechange', onCueChange);
    trackEl.addEventListener('load', onCueChange);
    onCueChange();
    return () => {
      track.removeEventListener('cuechange', onCueChange);
      trackEl.removeEventListener('load', onCueChange);
      setCueTexts([]);
    };
  }, [selectedSubtitle]);

  const togglePip = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement === video) {
        await document.exitPictureInPicture();
      } else {
        await video.requestPictureInPicture();
      }
    } catch {
      // Ignore cancelled or blocked PiP requests
    }
  }, []);

  useEffect(() => {
    if (!pipToggleRef) return;
    pipToggleRef.current = () => {
      void togglePip();
    };
    return () => {
      pipToggleRef.current = null;
    };
  }, [pipToggleRef, togglePip]);

  useEffect(() => {
    onPipChangeRef.current?.(inPip);
  }, [inPip]);

  // Track standard browser Picture-in-Picture state across episode switches and track refreshes
  const hasVideo = Boolean(playbackInfo);
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !hasVideo) {
      setInPip(false);
      return;
    }
    setInPip(document.pictureInPictureElement === video);
    const onEnter = () => setInPip(true);
    const onLeave = () => setInPip(false);
    video.addEventListener('enterpictureinpicture', onEnter);
    video.addEventListener('leavepictureinpicture', onLeave);
    return () => {
      video.removeEventListener('enterpictureinpicture', onEnter);
      video.removeEventListener('leavepictureinpicture', onLeave);
      setInPip(false);
    };
  }, [hasVideo]);

  // Sync play/pause
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !hasVideo) return;
    if (isPlaying && video.paused) {
      startPlaying(video, onPlayingStateChange);
    } else if (!isPlaying && !video.paused) {
      video.pause();
    }
  }, [isPlaying, hasVideo, onPlayingStateChange]);

  // Volume, mute and speed, also for a video element that was just created or got a new source.
  // Loading a source resets the speed to defaultPlaybackRate, so that is set too.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = Math.max(0, Math.min(1, volume / 100));
    video.muted = muted;
    video.defaultPlaybackRate = playbackRate;
    video.playbackRate = playbackRate;
  }, [volume, muted, playbackRate, hasVideo, hlsUrl, shouldDirectPlay]);

  // Apply explicit user seeks and flush progress immediately so refresh resumes accurately
  const progressItemId = playbackInfo?.itemId;
  const progressMediaSourceId = playbackInfo?.mediaSourceId;
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !seekRequest || !progressItemId) return;
    if (appliedSeekNonceRef.current === seekRequest.nonce) return;
    appliedSeekNonceRef.current = seekRequest.nonce;
    explicitSeekRef.current = true;
    stoppedReportedRef.current = false;
    lastTimeRef.current = seekRequest.sec;
    if (video.readyState >= 1) {
      video.currentTime = seekRequest.sec;
    } else {
      pendingSeekRef.current = seekRequest.sec;
    }
    if (seekRequest.save !== false && (seekRequest.sec > 1 || playbackStartedRef.current)) {
      void saveProgressRef
        .current({
          itemId: progressItemId,
          mediaSourceId: progressMediaSourceId || progressItemId,
          positionSec: seekRequest.sec,
          isPaused: !isPlayingRef.current,
          stopped: false,
        })
        .catch(() => {});
    }
  }, [seekRequest, progressItemId, progressMediaSourceId]);

  // Periodic Jellyfin progress sync (every 8s + on pause, pagehide/refresh, unmount, or item switch)
  useEffect(() => {
    if (!progressItemId) return;
    const mediaSourceId = progressMediaSourceId || progressItemId;
    const report = (stopped = false) => {
      void saveProgressRef
        .current({
          itemId: progressItemId,
          mediaSourceId,
          positionSec: lastTimeRef.current,
          isPaused: !isPlayingRef.current,
          stopped,
        })
        .catch(() => {});
    };

    const handlePageHide = () => {
      if (
        !shouldFlushProgress({
          positionSec: lastTimeRef.current,
          playbackStarted: playbackStartedRef.current,
          explicitSeek: explicitSeekRef.current,
          stoppedReported: stoppedReportedRef.current,
        })
      ) {
        return;
      }
      stoppedReportedRef.current = true;
      void fetch('/api/playback/progress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        keepalive: true,
        body: JSON.stringify({
          itemId: progressItemId,
          mediaSourceId,
          positionSec: lastTimeRef.current,
          isPaused: !isPlayingRef.current,
          stopped: true,
        }),
      }).catch(() => {});
    };

    const interval = setInterval(() => {
      if (isPlayingRef.current && lastTimeRef.current > 1) report(false);
    }, 8000);

    window.addEventListener('pagehide', handlePageHide);

    return () => {
      clearInterval(interval);
      window.removeEventListener('pagehide', handlePageHide);
      if (
        shouldFlushProgress({
          positionSec: lastTimeRef.current,
          playbackStarted: playbackStartedRef.current,
          explicitSeek: explicitSeekRef.current,
          stoppedReported: stoppedReportedRef.current,
        })
      ) {
        stoppedReportedRef.current = true;
        report(true);
      }
    };
  }, [progressItemId, progressMediaSourceId]);

  if (!playbackInfo) {
    return (
      <>
        <MediaImage
          src={fallbackImage}
          skeleton={false}
          className="h-full w-full bg-black"
          imgClassName={`h-full w-full transition-[opacity,filter] duration-500 ${
            theaterMode || isFullscreen ? 'object-contain' : 'object-cover'
          } ${isPlaying ? 'brightness-[0.84]' : 'brightness-[0.65]'}`}
        />
        {streamError && !loadingStream ? (
          <div
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            className="absolute inset-0 flex items-center justify-center p-6 pointer-coarse:pointer-events-none pointer-coarse:z-30"
          >
            <div className="pointer-events-auto flex max-w-md flex-col items-center gap-3 rounded-2xl border border-white/15 bg-black/80 px-6 py-5 pointer-coarse:gap-1.5 pointer-coarse:py-3 text-center shadow-2xl backdrop-blur-md">
              <AlertCircle className="h-7 w-7 text-amber-400" />
              <div className="flex flex-col gap-1">
                <p className="text-sm font-semibold text-white">Could not load the video</p>
                <p className="text-xs text-zinc-300">{streamError}</p>
              </div>
              {onRetryStream && (
                <button
                  type="button"
                  onClick={onRetryStream}
                  className="mt-1 inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition-colors hover:border-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)]"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Try Again
                </button>
              )}
            </div>
          </div>
        ) : (
          <button
            onClick={handleSurfaceClick}
            onDoubleClick={handleSurfaceDoubleClick}
            aria-label={isPlaying ? 'Pause' : playLock || 'Play'}
            title={!isPlaying && playLock ? playLock : undefined}
            className="absolute inset-0 flex items-center justify-center"
          >
            {!loadingStream && !isPlaying && !touch && <BigPlayIcon playLock={playLock} />}
          </button>
        )}
        {loadingStream && <LoadingSpinner touch={touch} />}
      </>
    );
  }

  const controlsCoverSubtitles =
    touch && controlsVisible && picture.viewportHeight < MIN_SHARED_HEIGHT_PX;

  return (
    <>
      <video
        ref={setVideoElement}
        playsInline
        data-pip={inPip ? 'true' : undefined}
        crossOrigin="anonymous"
        poster={fallbackImage}
        onClick={handleSurfaceClick}
        onDoubleClick={handleSurfaceDoubleClick}
        onWaiting={() => {
          setBuffering(true);
          onLoadingChange?.(true);
        }}
        onCanPlay={(e) => {
          setBuffering(false);
          onLoadingChange?.(false);
          if (isPlayingRef.current && e.currentTarget.paused) {
            startPlaying(e.currentTarget, onPlayingStateChange);
          }
        }}
        onSeeked={() => {
          setBuffering(false);
          onLoadingChange?.(false);
        }}
        onPlaying={() => {
          playbackStartedRef.current = true;
          stoppedReportedRef.current = false;
          setBuffering(false);
          onLoadingChange?.(false);
          onPlayingStateChange(true);
        }}
        onPause={(e) => {
          onPlayingStateChange(false);
          if (
            !e.currentTarget.ended &&
            shouldFlushProgress({
              positionSec: e.currentTarget.currentTime,
              playbackStarted: playbackStartedRef.current,
              explicitSeek: explicitSeekRef.current,
              stoppedReported: stoppedReportedRef.current,
            })
          ) {
            lastTimeRef.current = e.currentTarget.currentTime;
            void saveProgressRef
              .current({
                itemId: playbackInfo.itemId,
                mediaSourceId: playbackInfo.mediaSourceId,
                positionSec: e.currentTarget.currentTime,
                isPaused: true,
                stopped: false,
              })
              .catch(() => {});
          }
        }}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) onDurationChange(d, playbackInfo.itemId);
        }}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          lastTimeRef.current = v.currentTime;
          if (v.currentTime > 1) playbackStartedRef.current = true;
          onTimeUpdate(v.currentTime, playbackInfo.itemId);
          if (v.buffered.length > 0 && Number.isFinite(v.duration) && v.duration > 0) {
            const end = v.buffered.end(v.buffered.length - 1);
            onBufferedChange(Math.min(100, (end / v.duration) * 100), playbackInfo.itemId);
          }
        }}
        onEnded={(e) => {
          const v = e.currentTarget;
          const endPos =
            Number.isFinite(v.duration) && v.duration > 0 ? v.duration : lastTimeRef.current;
          lastTimeRef.current = endPos;
          if (!stoppedReportedRef.current) {
            stoppedReportedRef.current = true;
            void saveProgressRef
              .current({
                itemId: playbackInfo.itemId,
                mediaSourceId: playbackInfo.mediaSourceId,
                positionSec: endPos,
                isPaused: true,
                stopped: true,
              })
              .catch(() => {});
          }
          onEnded(playbackInfo.itemId);
        }}
        className="h-full w-full bg-black object-contain"
      >
        {selectedSubtitle && (
          <track
            ref={trackElRef}
            key={selectedSubtitle.vttUrl}
            default
            kind="subtitles"
            src={selectedSubtitle.vttUrl}
            srcLang={selectedSubtitle.language}
            label={selectedSubtitle.label}
          />
        )}
      </video>

      {/* Subtitles: outlined white text, as wide as the picture and at the bottom of the player */}
      {selectedSubtitle && cueLines.length > 0 && !inPip && !controlsCoverSubtitles && (
        <div
          className="pointer-events-none absolute left-1/2 z-10 flex -translate-x-1/2 flex-col items-center gap-[0.1em] text-center transition-[bottom] duration-200"
          style={{
            width: picture.width * 0.9,
            fontSize: subtitleFontPx(subtitleSize, picture.viewportHeight, touch),
            bottom: Math.max(
              picture.viewportHeight * 0.04,
              !controlsVisible
                ? 0
                : touch
                  ? TOUCH_CONTROLS_CLEARANCE_PX
                  : Math.min(CONTROLS_CLEARANCE_PX, Math.max(52, picture.viewportHeight * 0.24))
            ),
          }}
        >
          {cueLines.map((line, idx) => (
            <span
              key={idx}
              className="text-balance whitespace-pre-line px-[0.3em] font-sans font-semibold leading-snug tracking-[0.01em] text-white"
              style={{
                paintOrder: 'stroke fill',
                WebkitTextStroke: '0.14em rgba(0, 0, 0, 0.92)',
                textShadow: '0 0.07em 0.2em rgba(0,0,0,0.9), 0 0 0.1em rgba(0,0,0,0.95)',
              }}
            >
              {line}
            </span>
          ))}
        </div>
      )}

      {showSpinner && <LoadingSpinner touch={touch} />}

      {!isPlaying && !buffering && !loadingStream && !touch && (
        <button
          onClick={handleSurfaceClick}
          onDoubleClick={handleSurfaceDoubleClick}
          aria-label={playLock || 'Play'}
          title={playLock || undefined}
          className="absolute inset-0 flex items-center justify-center"
        >
          <BigPlayIcon playLock={playLock} />
        </button>
      )}
    </>
  );
}

/** The big button in the middle of a paused video, a lock while a watch party waits. */
function BigPlayIcon({ playLock }: { playLock: string | null }) {
  if (playLock) {
    return (
      <div className="flex h-16 w-16 cursor-not-allowed items-center justify-center rounded-full border border-white/15 bg-black/70 text-zinc-300 shadow-2xl backdrop-blur-md">
        <Lock className="h-6 w-6" />
      </div>
    );
  }
  return (
    <div className="flex h-16 w-16 items-center justify-center rounded-full border border-white/25 bg-black/70 text-white shadow-2xl backdrop-blur-md transition-transform hover:scale-105">
      <Play className="ml-1 h-7 w-7 fill-current" />
    </div>
  );
}

/** Above the player controls and their shade. */
function LoadingSpinner({ touch }: { touch: boolean }) {
  return (
    <div
      role="status"
      aria-label="Loading"
      className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center"
    >
      {touch ? (
        <Loader2 className="h-10 w-10 animate-spin text-white" strokeWidth={1.75} />
      ) : (
        <div className="flex h-14 w-14 items-center justify-center rounded-full border border-white/20 bg-black/70 text-white backdrop-blur-md">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      )}
    </div>
  );
}
