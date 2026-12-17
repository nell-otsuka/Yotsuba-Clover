import { RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import { Loader2, Lock, PictureInPicture2, Play } from 'lucide-react';
import {
  browserSupportsHevc,
  buildHlsUrlWithAudio,
  canDirectPlayInBrowser,
  PlaybackInfo,
  PlaybackSubtitleTrack,
  ProgressReport,
} from '../../api/playbackApi';
import { MIN_RESUME_SEC } from '../../utils/skipSegments';
import { getDocumentPip } from '../../utils/pip';
import { cleanCueText, subtitleFontPx } from '../../utils/subtitles';
import { usePictureBox } from '../../hooks/usePictureBox';
import { MediaImage } from '../../components/ui/MediaImage';
import { SubtitleSize } from '../../types';

/** Subtitles stay above the player controls while they are shown. */
const CONTROLS_CLEARANCE_PX = 80;

function copyStylesToPipWindow(pipWin: Window): void {
  for (const node of document.querySelectorAll('link[rel="stylesheet"], style')) {
    pipWin.document.head.appendChild(node.cloneNode(true));
  }
}

interface VideoViewportProps {
  playbackInfo: PlaybackInfo | null;
  loadingStream: boolean;
  fallbackImage: string;
  isPlaying: boolean;
  controlsVisible: boolean;
  volume: number;
  muted: boolean;
  playbackRate: number;
  theaterMode: boolean;
  isFullscreen: boolean;
  selectedAudioIndex?: number;
  selectedSubtitle: PlaybackSubtitleTrack | null;
  subtitleSize: SubtitleSize;
  keepHonorifics: boolean;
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
  onTimeUpdate: (sec: number) => void;
  onDurationChange: (sec: number) => void;
  onBufferedChange: (pct: number) => void;
  onPlayingStateChange: (playing: boolean) => void;
  /** The video got stuck loading, or can play again. */
  onLoadingChange?: (loading: boolean) => void;
  onEnded: () => void;
  /** Saves the position in Jellyfin. */
  saveProgress: (report: ProgressReport) => Promise<void>;
}

export function VideoViewport({
  playbackInfo,
  loadingStream,
  fallbackImage,
  isPlaying,
  controlsVisible,
  volume,
  muted,
  playbackRate,
  theaterMode,
  isFullscreen,
  selectedAudioIndex,
  selectedSubtitle,
  subtitleSize,
  keepHonorifics,
  seekRequest,
  onTogglePlay,
  playLock,
  onToggleFullscreen,
  onTimeUpdate,
  onDurationChange,
  onBufferedChange,
  onPlayingStateChange,
  onLoadingChange,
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
  const pipHostRef = useRef<HTMLDivElement | null>(null);
  const pipStageRef = useRef<HTMLDivElement | null>(null);
  const docPipWindowRef = useRef<Window | null>(null);
  const [inNativePip, setInNativePip] = useState(false);
  const [inDocPip, setInDocPip] = useState(false);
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
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const resumeAppliedRef = useRef(false);
  const appliedSeekNonceRef = useRef<number | null>(seekRequest?.nonce ?? null);
  const pendingSeekRef = useRef<number | null>(null);
  const initialSeekSecRef = useRef<number | null>(seekRequest?.sec ?? null);
  const [buffering, setBuffering] = useState(false);
  const [forceHls, setForceHls] = useState(false);
  const [disableHevcHls, setDisableHevcHls] = useState(false);
  const [cueTexts, setCueTexts] = useState<string[]>([]);
  const picture = usePictureBox(videoRef, Boolean(playbackInfo));
  const cueLines = useMemo(() => {
    const lines: string[] = [];
    for (const raw of cueTexts) {
      const line = cleanCueText(raw, keepHonorifics);
      if (line && !lines.includes(line)) lines.push(line);
    }
    return lines;
  }, [cueTexts, keepHonorifics]);

  const hevcOk = !disableHevcHls && browserSupportsHevc(playbackInfo?.videoBitDepth || 8);

  const shouldDirectPlay =
    Boolean(playbackInfo) &&
    !forceHls &&
    canDirectPlayInBrowser(playbackInfo!, selectedAudioIndex, hevcOk);

  const hlsUrl = playbackInfo
    ? buildHlsUrlWithAudio(playbackInfo.hlsBaseUrl, selectedAudioIndex, hevcOk)
    : null;

  // Reset per-item flags
  useEffect(() => {
    resumeAppliedRef.current = false;
    lastTimeRef.current = 0;
    pendingSeekRef.current = null;
    setForceHls(false);
    setDisableHevcHls(false);
    setCueTexts([]);
  }, [playbackInfo?.itemId]);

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
        void video.play().catch(() => onPlayingStateChange(false));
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
          void video.play().catch(() => onPlayingStateChange(false));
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
    onCueChange();
    return () => {
      track.removeEventListener('cuechange', onCueChange);
      setCueTexts([]);
    };
  }, [selectedSubtitle]);

  const restoreDocPip = useCallback(() => {
    const stage = pipStageRef.current;
    const host = pipHostRef.current;
    if (stage && host && stage.parentElement !== host) {
      host.appendChild(stage);
    }
    docPipWindowRef.current = null;
    setInDocPip(false);
  }, []);

  const togglePip = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;

    const docPip = getDocumentPip();
    if (docPip) {
      if (docPipWindowRef.current && !docPipWindowRef.current.closed) {
        docPipWindowRef.current.close();
        restoreDocPip();
        return;
      }
      const stage = pipStageRef.current;
      if (!stage) return;
      try {
        const pipWin = await docPip.requestWindow({ width: 560, height: 315 });
        docPipWindowRef.current = pipWin;
        copyStylesToPipWindow(pipWin);
        pipWin.document.body.style.cssText =
          'margin:0;background:#000;overflow:hidden;width:100vw;height:100vh;';
        pipWin.document.body.appendChild(stage);
        setInDocPip(true);
        pipWin.addEventListener('pagehide', restoreDocPip, { once: true });
      } catch {
        // Ignore cancelled or blocked PiP requests
      }
      return;
    }

    if (document.pictureInPictureEnabled) {
      try {
        if (document.pictureInPictureElement === video) {
          await document.exitPictureInPicture();
        } else {
          await video.requestPictureInPicture();
        }
      } catch {
        // Ignore cancelled or blocked PiP requests
      }
    }
  }, [restoreDocPip]);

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
    onPipChangeRef.current?.(inNativePip || inDocPip);
  }, [inNativePip, inDocPip]);

  // Track native Web Picture-in-Picture (Safari, Chromium fallback)
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !playbackInfo) return;
    const onEnter = () => setInNativePip(true);
    const onLeave = () => setInNativePip(false);
    video.addEventListener('enterpictureinpicture', onEnter);
    video.addEventListener('leavepictureinpicture', onLeave);
    return () => {
      video.removeEventListener('enterpictureinpicture', onEnter);
      video.removeEventListener('leavepictureinpicture', onLeave);
      setInNativePip(false);
    };
  }, [playbackInfo]);

  // Restore stage from Document PiP before unmounting
  useEffect(() => {
    return () => {
      const pipWin = docPipWindowRef.current;
      restoreDocPip();
      if (pipWin && !pipWin.closed) pipWin.close();
    };
  }, [restoreDocPip]);

  // Sync play/pause
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !playbackInfo) return;
    if (isPlaying && video.paused) {
      void video.play().catch(() => onPlayingStateChange(false));
    } else if (!isPlaying && !video.paused) {
      video.pause();
    }
  }, [isPlaying, playbackInfo, onPlayingStateChange]);

  // Volume, mute and speed, also for a video element that was just created or got a new source.
  // Loading a source resets the speed to defaultPlaybackRate, so that is set too.
  const hasVideo = Boolean(playbackInfo);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = Math.max(0, Math.min(1, volume / 100));
    video.muted = muted;
    video.defaultPlaybackRate = playbackRate;
    video.playbackRate = playbackRate;
  }, [volume, muted, playbackRate, hasVideo, hlsUrl, shouldDirectPlay]);

  // Apply explicit user seeks and flush progress immediately so refresh resumes accurately
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !seekRequest || !playbackInfo) return;
    if (appliedSeekNonceRef.current === seekRequest.nonce) return;
    appliedSeekNonceRef.current = seekRequest.nonce;
    lastTimeRef.current = seekRequest.sec;
    if (video.readyState >= 1) {
      video.currentTime = seekRequest.sec;
    } else {
      pendingSeekRef.current = seekRequest.sec;
    }
    if (seekRequest.save !== false && seekRequest.sec > 1) {
      void saveProgressRef
        .current({
          itemId: playbackInfo.itemId,
          mediaSourceId: playbackInfo.mediaSourceId,
          positionSec: seekRequest.sec,
          isPaused: !isPlayingRef.current,
          stopped: false,
        })
        .catch(() => {});
    }
  }, [seekRequest, playbackInfo]);

  // Periodic Jellyfin progress sync (every 8s + on pause, pagehide/refresh, unmount, or item switch)
  useEffect(() => {
    if (!playbackInfo) return;
    const report = (stopped = false) => {
      void saveProgressRef
        .current({
          itemId: playbackInfo.itemId,
          mediaSourceId: playbackInfo.mediaSourceId,
          positionSec: lastTimeRef.current,
          isPaused: !isPlayingRef.current,
          stopped,
        })
        .catch(() => {});
    };

    const handlePageHide = () => {
      if (lastTimeRef.current <= 1) return;
      void fetch('/api/playback/progress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        keepalive: true,
        body: JSON.stringify({
          itemId: playbackInfo.itemId,
          mediaSourceId: playbackInfo.mediaSourceId,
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
      if (lastTimeRef.current > 1) report(true);
    };
  }, [playbackInfo]);

  if (!playbackInfo) {
    return (
      <>
        <MediaImage
          src={fallbackImage}
          skeleton={false}
          className="h-full w-full bg-black"
          imgClassName={`h-full w-full transition-all duration-500 ${
            theaterMode || isFullscreen ? 'object-contain' : 'object-cover'
          } ${isPlaying ? 'brightness-[0.84]' : 'brightness-[0.65]'}`}
        />
        <button
          onClick={handleSurfaceClick}
          onDoubleClick={handleSurfaceDoubleClick}
          aria-label={isPlaying ? 'Pause' : playLock || 'Play'}
          title={!isPlaying && playLock ? playLock : undefined}
          className="absolute inset-0 flex items-center justify-center"
        >
          {loadingStream ? (
            <div className="flex h-14 w-14 items-center justify-center rounded-full border border-white/20 bg-black/70 text-white backdrop-blur-md">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
          ) : !isPlaying ? (
            <BigPlayIcon playLock={playLock} />
          ) : null}
        </button>
      </>
    );
  }

  return (
    <>
      <div ref={pipHostRef} className="relative h-full w-full">
        <div ref={pipStageRef} className="relative h-full w-full bg-black">
          <video
            ref={setVideoElement}
            playsInline
            data-pip={inNativePip ? 'true' : undefined}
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
                void e.currentTarget.play().catch(() => onPlayingStateChange(false));
              }
            }}
            onSeeked={() => {
              setBuffering(false);
              onLoadingChange?.(false);
            }}
            onPlaying={() => {
              setBuffering(false);
              onLoadingChange?.(false);
              onPlayingStateChange(true);
            }}
            onPause={() => onPlayingStateChange(false)}
            onLoadedMetadata={(e) => {
              const d = e.currentTarget.duration;
              if (Number.isFinite(d) && d > 0) onDurationChange(d);
            }}
            onTimeUpdate={(e) => {
              const v = e.currentTarget;
              lastTimeRef.current = v.currentTime;
              onTimeUpdate(v.currentTime);
              if (v.buffered.length > 0 && Number.isFinite(v.duration) && v.duration > 0) {
                const end = v.buffered.end(v.buffered.length - 1);
                onBufferedChange(Math.min(100, (end / v.duration) * 100));
              }
            }}
            onEnded={onEnded}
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

          {/* Subtitles: outlined white text placed across the full playback viewport including black bars */}
          {selectedSubtitle && cueLines.length > 0 && !inNativePip && (
            <div
              className="pointer-events-none absolute left-1/2 z-10 flex -translate-x-1/2 flex-col items-center gap-[0.1em] text-center transition-[bottom] duration-200"
              style={{
                width: picture.viewportWidth * 0.9,
                fontSize: subtitleFontPx(subtitleSize, picture.viewportHeight),
                bottom: Math.max(
                  picture.viewportHeight * 0.04,
                  controlsVisible && !inDocPip ? CONTROLS_CLEARANCE_PX : 0
                ),
              }}
            >
              {cueLines.map((line, idx) => (
                <span
                  key={idx}
                  className="whitespace-pre-line px-[0.3em] font-sans font-semibold leading-snug tracking-[0.01em] text-white"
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
        </div>
      </div>

      {inDocPip && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/90 text-center">
          <PictureInPicture2 className="h-8 w-8 text-zinc-400" />
          <p className="text-sm font-medium text-zinc-200">Playing in Picture-in-Picture</p>
          <button
            type="button"
            onClick={() => void togglePip()}
            className="rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white/20"
          >
            Return to tab
          </button>
        </div>
      )}

      {(buffering || loadingStream) && !inDocPip && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full border border-white/20 bg-black/70 text-white backdrop-blur-md">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        </div>
      )}

      {!isPlaying && !buffering && !loadingStream && !inDocPip && (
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
