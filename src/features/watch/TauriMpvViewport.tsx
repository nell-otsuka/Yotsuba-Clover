import { useEffect, useRef, useState } from 'react';
import { Loader2, Play } from 'lucide-react';
import {
  playbackApi,
  PlaybackInfo,
  PlaybackSubtitleTrack,
} from '../../api/playbackApi';
import {
  listenMpvEvents,
  mpvCommand,
  mpvHide,
  mpvLoad,
  mpvSetBounds,
} from '../../utils/tauriMpv';

interface TauriMpvViewportProps {
  playbackInfo: PlaybackInfo;
  mpvPath?: string;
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
  onPlaybackModeChange?: (mode: string) => void;
  onEnded: () => void;
  onStreamError: (msg: string) => void;
}

export function TauriMpvViewport({
  playbackInfo,
  mpvPath,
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
  onPlaybackModeChange,
  onEnded,
  onStreamError,
}: TauriMpvViewportProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const lastTimeRef = useRef(0);
  const durationRef = useRef(playbackInfo.durationSec || 1);
  const [buffering, setBuffering] = useState(true);

  // Activate transparent cutout CSS class & clean up embedded mpv on unmount
  useEffect(() => {
    document.documentElement.classList.add('tauri-mpv-active');
    return () => {
      document.documentElement.classList.remove('tauri-mpv-active');
      void mpvHide().catch(() => {});
    };
  }, []);

  // Keep native Win32 mpv HWND glued pixel-for-pixel to the cutout rect
  useEffect(() => {
    let rafId = 0;
    const syncBounds = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        const el = boxRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        void mpvSetBounds({
          x: Math.round(rect.left * dpr),
          y: Math.round(rect.top * dpr),
          width: Math.max(1, Math.round(rect.width * dpr)),
          height: Math.max(1, Math.round(rect.height * dpr)),
        }).catch(() => {});
      });
    };

    syncBounds();
    const ro = new ResizeObserver(syncBounds);
    if (boxRef.current) ro.observe(boxRef.current);
    window.addEventListener('resize', syncBounds);
    window.addEventListener('scroll', syncBounds, true);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener('resize', syncBounds);
      window.removeEventListener('scroll', syncBounds, true);
    };
  }, [theaterMode, isFullscreen]);

  // Listen to live mpv JSON IPC property events
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    void listenMpvEvents((ev) => {
      if (ev.event !== 'property-change') return;
      if (ev.name === 'time-pos' && typeof ev.data === 'number') {
        lastTimeRef.current = ev.data;
        onTimeUpdate(ev.data);
      } else if (ev.name === 'duration' && typeof ev.data === 'number' && ev.data > 0) {
        durationRef.current = ev.data;
        onDurationChange(ev.data);
      } else if (ev.name === 'pause' && typeof ev.data === 'boolean') {
        onPlayingStateChange(!ev.data);
      } else if (ev.name === 'core-idle' && typeof ev.data === 'boolean') {
        setBuffering(ev.data && isPlaying);
      } else if (ev.name === 'eof-reached' && ev.data === true) {
        onEnded();
      } else if (ev.name === 'demuxer-cache-duration' && typeof ev.data === 'number') {
        const pct = Math.min(
          100,
          ((lastTimeRef.current + ev.data) / Math.max(1, durationRef.current)) * 100
        );
        onBufferedChange(pct);
      }
    }).then((fn) => {
      unlisten = fn;
    });

    return () => {
      unlisten?.();
    };
  }, [
    isPlaying,
    onBufferedChange,
    onDurationChange,
    onEnded,
    onPlayingStateChange,
    onTimeUpdate,
  ]);

  // Load direct Jellyfin stream into native GPU-accelerated mpv
  useEffect(() => {
    let cancelled = false;
    setBuffering(true);
    const codec = playbackInfo.videoCodec ? ` · ${playbackInfo.videoCodec.toUpperCase()}` : '';
    onPlaybackModeChange?.(`NATIVE MPV${codec}`);

    playbackApi
      .getNativeSource(playbackInfo.itemId, playbackInfo.mediaSourceId)
      .then(({ streamUrl }) => {
        if (cancelled) return;
        return mpvLoad({
          url: streamUrl,
          startSec: playbackInfo.resumeSec || 0,
          volume,
          muted,
          speed: playbackRate,
          mpvPath,
        });
      })
      .then(() => {
        if (!cancelled) setBuffering(false);
      })
      .catch((err) => {
        if (!cancelled) {
          setBuffering(false);
          const msg =
            err instanceof Error
              ? err.message
              : typeof err === 'string'
              ? err
              : 'Embedded mpv failed to start';
          onStreamError(msg);
        }
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playbackInfo.itemId, playbackInfo.mediaSourceId]);

  // Sync play/pause
  useEffect(() => {
    void mpvCommand(['set_property', 'pause', !isPlaying]).catch(() => {});
  }, [isPlaying]);

  // Sync volume, mute, playback speed
  useEffect(() => {
    void mpvCommand(['set_property', 'volume', volume]).catch(() => {});
    void mpvCommand(['set_property', 'mute', muted]).catch(() => {});
    void mpvCommand(['set_property', 'speed', playbackRate]).catch(() => {});
  }, [volume, muted, playbackRate]);

  // Apply explicit user seeks
  useEffect(() => {
    if (!seekRequest) return;
    lastTimeRef.current = seekRequest.sec;
    void mpvCommand(['seek', seekRequest.sec, 'absolute']).catch(() => {});
  }, [seekRequest]);

  // Map selected Jellyfin audio track to mpv 1-based aid
  useEffect(() => {
    if (selectedAudioIndex === undefined) return;
    const pos = playbackInfo.audioTracks.findIndex((t) => t.index === selectedAudioIndex);
    if (pos >= 0) {
      void mpvCommand(['set_property', 'aid', pos + 1]).catch(() => {});
    }
  }, [selectedAudioIndex, playbackInfo.audioTracks]);

  // Map selected Jellyfin subtitle track to mpv 1-based sid (native libass!)
  useEffect(() => {
    if (!selectedSubtitle) {
      void mpvCommand(['set_property', 'sid', 'no']).catch(() => {});
      return;
    }
    const pos = playbackInfo.subtitleTracks.findIndex((t) => t.index === selectedSubtitle.index);
    if (pos >= 0) {
      void mpvCommand(['set_property', 'sid', pos + 1]).catch(() => {});
    }
  }, [selectedSubtitle, playbackInfo.subtitleTracks]);

  // Periodic Jellyfin watch-progress reporting (every 8s + on unmount)
  useEffect(() => {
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

    const timer = setInterval(() => {
      if (isPlaying && lastTimeRef.current > 1) report(false);
    }, 8000);

    return () => {
      clearInterval(timer);
      if (lastTimeRef.current > 1) report(true);
    };
  }, [playbackInfo.itemId, playbackInfo.mediaSourceId, isPlaying]);

  return (
    <div ref={boxRef} onClick={onTogglePlay} className="relative h-full w-full cursor-pointer bg-transparent">
      {buffering && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full border border-white/20 bg-black/70 text-white backdrop-blur-md">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        </div>
      )}

      {!isPlaying && !buffering && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onTogglePlay();
          }}
          aria-label="Play"
          className="absolute inset-0 flex items-center justify-center"
        >
          <div className="flex h-16 w-16 items-center justify-center rounded-full border border-white/25 bg-black/70 text-white shadow-2xl backdrop-blur-md transition-transform hover:scale-105">
            <Play className="ml-1 h-7 w-7 fill-current" />
          </div>
        </button>
      )}
    </div>
  );
}
