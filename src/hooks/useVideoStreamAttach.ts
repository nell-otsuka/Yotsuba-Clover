import type { MutableRefObject } from 'react';
import Hls from 'hls.js';
import type { PlaybackInfo } from '../api/playbackApi';
import { MIN_RESUME_SEC } from '../utils/skipSegments';
import { startPlaying } from './useVideoElementSync';

/** After the connection is lost, the video tries again this often before it asks the viewer. */
export const STREAM_RETRIES = 3;
export const STREAM_RETRY_MS = 3000;

export interface StreamAttachContext {
  video: HTMLVideoElement;
  playbackInfo: PlaybackInfo;
  hlsUrl: string;
  resumePosition: number;
  hevcOk: boolean;
  isPlayingRef: MutableRefObject<boolean>;
  pendingSeekRef: MutableRefObject<number | null>;
  onPlayingStateChangeRef: MutableRefObject<(playing: boolean) => void>;
  setBuffering: (val: boolean) => void;
  onForceHls: () => void;
  onDisableHevcHls: () => void;
}

export function resolveInitialResume(
  info: PlaybackInfo,
  resumeAppliedRef: MutableRefObject<boolean>,
  initialSeekSecRef: MutableRefObject<number | null>,
  lastTimeRef: MutableRefObject<number>,
  reportedRef: MutableRefObject<{ sec: number; at: number } | null>,
  pendingSeekRef: MutableRefObject<number | null>
): number {
  const initialSeek = initialSeekSecRef.current;
  initialSeekSecRef.current = null;
  // A seek that waits for the video is newer than the saved position. It is applied once the video loads.
  const requested = pendingSeekRef.current ?? initialSeek;
  const resumePosition =
    pendingSeekRef.current ??
    (resumeAppliedRef.current ? lastTimeRef.current : (initialSeek ?? info.resumeSec ?? 0));
  if (!resumeAppliedRef.current && requested === null) {
    reportedRef.current = { sec: resumePosition, at: 0 };
  }
  resumeAppliedRef.current = true;
  lastTimeRef.current = resumePosition;
  return resumePosition;
}

export function attachDirectStream(
  ctx: StreamAttachContext,
  retry: (status?: number) => void,
  applyResumeAndPlay: () => void
): () => void {
  const { video, playbackInfo, onForceHls } = ctx;
  const handleDirectError = () => {
    if (video.error?.code === MediaError.MEDIA_ERR_NETWORK) retry();
    else onForceHls();
  };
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

function bindHlsInstance(
  ctx: StreamAttachContext,
  retry: (status?: number) => void,
  playFile: (url: string) => void
): () => void {
  const { video, playbackInfo, hlsUrl, resumePosition, hevcOk } = ctx;
  let mediaErrors = 0;
  let activeHls: Hls | null = null;
  // Someone can jump before the first part of the video is here
  const applyPendingSeek = () => {
    if (ctx.pendingSeekRef.current === null) return;
    video.currentTime = ctx.pendingSeekRef.current;
    ctx.pendingSeekRef.current = null;
  };
  const destroyHls = () => {
    video.removeEventListener('loadedmetadata', applyPendingSeek);
    activeHls?.destroy();
    activeHls = null;
  };
  activeHls = new Hls({
    enableWorker: true,
    startPosition: resumePosition > MIN_RESUME_SEC ? resumePosition : -1,
    maxBufferLength: 30,
    backBufferLength: 30,
  });
  activeHls.loadSource(hlsUrl);
  activeHls.attachMedia(video);
  video.addEventListener('loadedmetadata', applyPendingSeek);
  activeHls.on(Hls.Events.MANIFEST_PARSED, () => {
    ctx.setBuffering(false);
    applyPendingSeek();
    if (ctx.isPlayingRef.current) startPlaying(video, ctx.onPlayingStateChangeRef.current);
  });
  activeHls.on(Hls.Events.ERROR, (_evt, data) => {
    if (!data.fatal) return;
    if (data.details === Hls.ErrorDetails.MANIFEST_INCOMPATIBLE_CODECS_ERROR && hevcOk) {
      destroyHls();
      ctx.onDisableHevcHls();
      return;
    }
    if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
      destroyHls();
      retry(data.response?.code || undefined);
    } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaErrors < STREAM_RETRIES) {
      mediaErrors += 1;
      activeHls?.recoverMediaError();
    } else {
      destroyHls();
      playFile(playbackInfo.directUrl);
    }
  });
  return destroyHls;
}

export function attachHlsOrFileStream(
  ctx: StreamAttachContext,
  fail: (status?: number) => void,
  retry: (status?: number) => void,
  applyResumeAndPlay: () => void
): () => void {
  const { video, playbackInfo, hlsUrl } = ctx;
  let destroyHls = () => {};
  const handleFileError = () => {
    if (video.error?.code === MediaError.MEDIA_ERR_NETWORK) retry();
    else fail(500);
  };
  const playFile = (url: string) => {
    video.src = url;
    video.addEventListener('loadedmetadata', applyResumeAndPlay, { once: true });
    video.addEventListener('error', handleFileError, { once: true });
  };

  if (Hls.isSupported()) {
    destroyHls = bindHlsInstance(ctx, retry, playFile);
  } else {
    const canAppleHls = Boolean(video.canPlayType('application/vnd.apple.mpegurl'));
    playFile(canAppleHls ? hlsUrl : playbackInfo.directUrl);
  }

  return () => {
    video.removeEventListener('loadedmetadata', applyResumeAndPlay);
    video.removeEventListener('error', handleFileError);
    destroyHls();
    video.removeAttribute('src');
    video.load();
  };
}
