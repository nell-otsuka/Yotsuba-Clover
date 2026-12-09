import { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import { Loader2, Play } from 'lucide-react';
import {
  buildHlsUrlWithAudio,
  playbackApi,
  PlaybackInfo,
  PlaybackSubtitleTrack,
} from '../../api/playbackApi';

interface VideoViewportProps {
  playbackInfo: PlaybackInfo | null;
  loadingStream: boolean;
  fallbackImage: string;
  title: string;
  isPlaying: boolean;
  volume: number;
  muted: boolean;
  playbackRate: number;
  theaterMode: boolean;
  isFullscreen: boolean;
  selectedAudioIndex?: number;
  selectedSubtitle: PlaybackSubtitleTrack | null;
  seekRequest: { sec: number; nonce: number } | null;
  onTogglePlay: () => void;
  onTimeUpdate: (sec: number) => void;
  onDurationChange: (sec: number) => void;
  onBufferedChange: (pct: number) => void;
  onPlayingStateChange: (playing: boolean) => void;
  onEnded: () => void;
  onStreamError: (msg: string) => void;
}

export function VideoViewport({
  playbackInfo,
  loadingStream,
  fallbackImage,
  title,
  isPlaying,
  volume,
  muted,
  playbackRate,
  theaterMode,
  isFullscreen,
  selectedAudioIndex,
  selectedSubtitle,
  seekRequest,
  onTogglePlay,
  onTimeUpdate,
  onDurationChange,
  onBufferedChange,
  onPlayingStateChange,
  onEnded,
  onStreamError,
}: VideoViewportProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastTimeRef = useRef(0);
  const resumeAppliedRef = useRef(false);
  const [buffering, setBuffering] = useState(false);

  const hlsUrl = playbackInfo
    ? buildHlsUrlWithAudio(playbackInfo.hlsBaseUrl, selectedAudioIndex)
    : null;

  // Attach / re-attach HLS stream when item or selected audio track changes
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !playbackInfo || !hlsUrl) return;

    const resumePosition = resumeAppliedRef.current
      ? lastTimeRef.current
      : playbackInfo.resumeSec || 0;
    resumeAppliedRef.current = true;

    let hls: Hls | null = null;
    setBuffering(true);

    const applyResumeAndPlay = () => {
      if (resumePosition > 3 && Number.isFinite(video.duration) && resumePosition < video.duration - 5) {
        video.currentTime = resumePosition;
      } else if (resumePosition > 3 && !Number.isFinite(video.duration)) {
        video.currentTime = resumePosition;
      }
      if (isPlaying) {
        void video.play().catch(() => {
          onPlayingStateChange(false);
        });
      }
    };

    if (Hls.isSupported()) {
      hls = new Hls({
        enableWorker: true,
        startPosition: resumePosition > 3 ? resumePosition : -1,
        maxBufferLength: 30,
        backBufferLength: 30,
      });
      hls.loadSource(hlsUrl);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        setBuffering(false);
        if (isPlaying) {
          void video.play().catch(() => onPlayingStateChange(false));
        }
      });
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          hls?.startLoad();
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          hls?.recoverMediaError();
        } else {
          // Fallback to Direct Stream if HLS transcode fails
          hls?.destroy();
          hls = null;
          video.src = playbackInfo.directUrl;
          video.addEventListener('loadedmetadata', applyResumeAndPlay, { once: true });
          onStreamError('Switched to direct stream');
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
      if (hls) {
        hls.destroy();
      }
      video.removeAttribute('src');
      video.load();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playbackInfo?.itemId, hlsUrl]);

  // Reset resume flag when item changes
  useEffect(() => {
    resumeAppliedRef.current = false;
    lastTimeRef.current = 0;
  }, [playbackInfo?.itemId]);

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

  // Sync volume, muted, speed
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = Math.max(0, Math.min(1, volume / 100));
    video.muted = muted;
    video.playbackRate = playbackRate;
  }, [volume, muted, playbackRate]);

  // Apply explicit user seeks
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !seekRequest || !playbackInfo) return;
    video.currentTime = seekRequest.sec;
    lastTimeRef.current = seekRequest.sec;
  }, [seekRequest, playbackInfo]);

  // Activate selected WebVTT subtitle track
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const tracks = video.textTracks;
    for (let i = 0; i < tracks.length; i++) {
      tracks[i].mode = selectedSubtitle ? 'showing' : 'hidden';
    }
  }, [selectedSubtitle]);

  // Periodic Jellyfin progress sync (every 8s + on pause + on unmount)
  useEffect(() => {
    if (!playbackInfo) return;
    const report = (stopped = false) => {
      void playbackApi
        .reportProgress({
          itemId: playbackInfo.itemId,
          mediaSourceId: playbackInfo.mediaSourceId,
          positionSec: lastTimeRef.current,
          isPaused: !isPlaying,
          stopped,
        })
        .catch(() => {});
    };

    const interval = setInterval(() => {
      if (isPlaying && lastTimeRef.current > 1) report(false);
    }, 8000);

    return () => {
      clearInterval(interval);
      if (lastTimeRef.current > 1) report(true);
    };
  }, [playbackInfo, isPlaying]);

  if (!playbackInfo) {
    return (
      <>
        <img
          src={fallbackImage}
          alt={title}
          className={`h-full w-full transition-all duration-500 ${
            theaterMode || isFullscreen ? 'object-contain' : 'object-cover'
          } ${isPlaying ? 'brightness-[0.84]' : 'brightness-[0.65]'}`}
        />
        <button
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'Pause' : 'Play'}
          className="absolute inset-0 flex items-center justify-center"
        >
          {loadingStream ? (
            <div className="flex h-14 w-14 items-center justify-center rounded-full border border-white/20 bg-black/70 text-white backdrop-blur-md">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
          ) : !isPlaying ? (
            <div className="flex h-16 w-16 items-center justify-center rounded-full border border-white/25 bg-black/70 text-white shadow-2xl backdrop-blur-md transition-transform hover:scale-105">
              <Play className="ml-1 h-7 w-7 fill-current" />
            </div>
          ) : null}
        </button>
      </>
    );
  }

  return (
    <>
      <video
        ref={videoRef}
        playsInline
        crossOrigin="anonymous"
        poster={fallbackImage}
        onClick={onTogglePlay}
        onWaiting={() => setBuffering(true)}
        onPlaying={() => {
          setBuffering(false);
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
        className="h-full w-full cursor-pointer bg-black object-contain"
      >
        {selectedSubtitle && (
          <track
            key={selectedSubtitle.vttUrl}
            kind="subtitles"
            src={selectedSubtitle.vttUrl}
            srcLang={selectedSubtitle.language}
            label={selectedSubtitle.label}
            default
          />
        )}
      </video>

      {(buffering || loadingStream) && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full border border-white/20 bg-black/70 text-white backdrop-blur-md">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        </div>
      )}

      {!isPlaying && !buffering && !loadingStream && (
        <button
          onClick={onTogglePlay}
          aria-label="Play"
          className="absolute inset-0 flex items-center justify-center"
        >
          <div className="flex h-16 w-16 items-center justify-center rounded-full border border-white/25 bg-black/70 text-white shadow-2xl backdrop-blur-md transition-transform hover:scale-105">
            <Play className="ml-1 h-7 w-7 fill-current" />
          </div>
        </button>
      )}
    </>
  );
}
