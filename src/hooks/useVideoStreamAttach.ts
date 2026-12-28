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
  disableHevcHls: boolean;
  isPlayingRef: MutableRefObject<boolean>;
  pendingSeekRef: MutableRefObject<number | null>;
  onPlayingStateChangeRef: MutableRefObject<(playing: boolean) => void>;
  setBuffering: (val: boolean) => void;
  setForceHls: (val: boolean) => void;
  setDisableHevcHls: (val: boolean) => void;
}

export function resolveInitialResume(
  info: PlaybackInfo,
  resumeAppliedRef: MutableRefObject<boolean>,
  initialSeekSecRef: MutableRefObject<number | null>,
  lastTimeRef: MutableRefObject<number>,
  reportedRef: MutableRefObject<{ sec: number; at: number } | null>
): number {
  const initialSeek = initialSeekSecRef.current;
  initialSeekSecRef.current = null;
  const resumePosition = resumeAppliedRef.current
    ? lastTimeRef.current
    : (initialSeek ?? info.resumeSec ?? 0);
  if (!resumeAppliedRef.current && initialSeek === null) {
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
  const { video, playbackInfo, setForceHls } = ctx;
  const handleDirectError = () => {
    if (video.error?.code === MediaError.MEDIA_ERR_NETWORK) retry();
    else setForceHls(true);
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
): Hls {
  const { video, playbackInfo, hlsUrl, resumePosition, disableHevcHls } = ctx;
  let mediaErrors = 0;
  let activeHls: Hls | null = new Hls({
    enableWorker: true,
    startPosition: resumePosition > MIN_RESUME_SEC ? resumePosition : -1,
    maxBufferLength: 30,
    backBufferLength: 30,
  });
  activeHls.loadSource(hlsUrl);
  activeHls.attachMedia(video);
  activeHls.on(Hls.Events.MANIFEST_PARSED, () => {
    ctx.setBuffering(false);
    if (ctx.pendingSeekRef.current !== null) {
      video.currentTime = ctx.pendingSeekRef.current;
      ctx.pendingSeekRef.current = null;
    }
    if (ctx.isPlayingRef.current) startPlaying(video, ctx.onPlayingStateChangeRef.current);
  });
  activeHls.on(Hls.Events.ERROR, (_evt, data) => {
    if (!data.fatal) return;
    if (data.details === Hls.ErrorDetails.MANIFEST_INCOMPATIBLE_CODECS_ERROR && !disableHevcHls) {
      activeHls?.destroy();
      activeHls = null;
      ctx.setDisableHevcHls(true);
      return;
    }
    if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
      retry(data.response?.code || undefined);
    } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaErrors < STREAM_RETRIES) {
      mediaErrors += 1;
      activeHls?.recoverMediaError();
    } else {
      activeHls?.destroy();
      activeHls = null;
      playFile(playbackInfo.directUrl);
    }
  });
  return activeHls;
}

export function attachHlsOrFileStream(
  ctx: StreamAttachContext,
  fail: (status?: number) => void,
  retry: (status?: number) => void,
  applyResumeAndPlay: () => void
): () => void {
  const { video, playbackInfo, hlsUrl } = ctx;
  let hls: Hls | null = null;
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
    hls = bindHlsInstance(ctx, retry, playFile);
  } else {
    const canAppleHls = Boolean(video.canPlayType('application/vnd.apple.mpegurl'));
    playFile(canAppleHls ? hlsUrl : playbackInfo.directUrl);
  }

  return () => {
    video.removeEventListener('loadedmetadata', applyResumeAndPlay);
    video.removeEventListener('error', handleFileError);
    if (hls) hls.destroy();
    video.removeAttribute('src');
    video.load();
  };
}
