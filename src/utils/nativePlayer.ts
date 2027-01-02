import type { PlaybackInfo, PlaybackSubtitleTrack } from '../api/playbackApi';
import type { SubtitleSize } from '../types';
import { mpvTracks } from './mpvSync';
import { isTauriRuntime, openServerPicker } from './tauriDesktop';

export interface NativeViewportRect {
  x: number;
  y: number;
  width: number;
  height: number;
  dpr: number;
  visible: boolean;
}

export type NativeSubtitleTrackSpec =
  | { mode: 'off' }
  | { mode: 'embedded'; trackIndex: number }
  | { mode: 'external'; url: string; label?: string };

export interface NativeOpenRequest {
  generation: number;
  streamUrl: string;
  startSec: number;
  paused: boolean;
  volume: number;
  muted: boolean;
  speed: number;
  isAnime: boolean;
  audioTrack?: number;
  subtitleTrack?: number;
  subtitlesOff: boolean;
  subtitleScale: number;
  subtitleLanguages: string;
  subtitleUrls: string[];
}

export interface NativePlayerStateEvent {
  generation: number;
  timeSec: number;
  durationSec?: number;
  bufferedSec?: number;
  paused: boolean;
  buffering: boolean;
  speed?: number;
  eof: boolean;
  error?: string | null;
}

export type NativePlayerEvent =
  | { type: 'state'; state: NativePlayerStateEvent }
  | { type: 'pip'; inPip: boolean }
  | { type: 'fullscreen'; isFullscreen: boolean }
  | { type: 'viewerPause'; paused: boolean; positionSec: number };

export interface NativePlayerCapabilities {
  pip: boolean;
  fullscreen: boolean;
  screenshot: boolean;
  switchServer?: boolean;
}

export interface NativePlayerBridge {
  capabilities: NativePlayerCapabilities;
  open(request: NativeOpenRequest): Promise<void> | void;
  setPaused(paused: boolean): Promise<void> | void;
  seek(sec: number): Promise<void> | void;
  setSpeed(rate: number): Promise<void> | void;
  setVolume(volume: number, muted: boolean): Promise<void> | void;
  setAudioTrack(trackInFile: number | null): Promise<void> | void;
  setSubtitleTrack(track: NativeSubtitleTrackSpec): Promise<void> | void;
  setSubtitleScale(scale: number): Promise<void> | void;
  setViewportRect(rect: NativeViewportRect): Promise<void> | void;
  setFullscreen?(fullscreen: boolean): Promise<void> | void;
  enterPip?(): Promise<void> | void;
  captureFrame?(): Promise<string | null>;
  openServerPicker?(): Promise<void> | void;
  close(): Promise<void> | void;
  subscribe(listener: (event: NativePlayerEvent) => void): () => void;
}

interface NativeWindow {
  __YOTSUBA_NATIVE_PLAYER__?: NativePlayerBridge;
}

const SUBTITLE_SCALE_BY_SIZE: Record<SubtitleSize, number> = {
  small: 0.85,
  normal: 1.0,
  large: 1.25,
  xlarge: 1.5,
};

export function getNativePlayer(): NativePlayerBridge | null {
  if (typeof window === 'undefined') return null;
  return (window as NativeWindow).__YOTSUBA_NATIVE_PLAYER__ ?? null;
}

export function hasNativePlayer(): boolean {
  return getNativePlayer() !== null;
}

export function usesWindowFullscreen(): boolean {
  return isTauriRuntime() || Boolean(getNativePlayer()?.capabilities.fullscreen);
}

export function canSwitchServer(): boolean {
  if (isTauriRuntime()) return true;
  const bridge = getNativePlayer();
  return Boolean(bridge?.capabilities.switchServer && bridge.openServerPicker);
}

export async function switchServer(): Promise<void> {
  if (isTauriRuntime()) {
    await openServerPicker();
    return;
  }
  await getNativePlayer()?.openServerPicker?.();
}

export function subtitleSizeToMpvScale(size: SubtitleSize): number {
  return SUBTITLE_SCALE_BY_SIZE[size] ?? 1.0;
}

export function resolveNativeSubtitleSpec(
  info: PlaybackInfo,
  selectedSubtitle: PlaybackSubtitleTrack | null
): NativeSubtitleTrackSpec {
  if (!selectedSubtitle) return { mode: 'off' };
  const mapped = mpvTracks(info, undefined, selectedSubtitle.index);
  if (mapped.subtitleTrack === undefined) return { mode: 'off' };
  return { mode: 'embedded', trackIndex: mapped.subtitleTrack };
}

export interface BuildNativeOpenRequestArgs {
  generation: number;
  origin: string;
  streamPath: string;
  info: PlaybackInfo;
  startSec: number;
  paused: boolean;
  volume: number;
  muted: boolean;
  speed: number;
  isAnime: boolean;
  selectedAudioIndex?: number;
  selectedSubtitle: PlaybackSubtitleTrack | null;
  subtitleSize: SubtitleSize;
  subtitleLanguages: string;
}

export function buildNativeOpenRequest(args: BuildNativeOpenRequestArgs): NativeOpenRequest {
  const tracks = mpvTracks(args.info, args.selectedAudioIndex, args.selectedSubtitle?.index ?? null);
  const streamUrl = new URL(args.streamPath, args.origin).href;
  const subtitleUrls = tracks.subtitleFiles.map((rel) => new URL(`${args.streamPath}${rel}`, args.origin).href);
  return {
    generation: args.generation,
    streamUrl,
    startSec: Math.max(0, args.startSec),
    paused: args.paused,
    volume: args.volume,
    muted: args.muted,
    speed: args.speed,
    isAnime: args.isAnime,
    audioTrack: tracks.audioTrack,
    subtitleTrack: tracks.subtitleTrack,
    subtitlesOff: args.selectedSubtitle === null,
    subtitleScale: subtitleSizeToMpvScale(args.subtitleSize),
    subtitleLanguages: args.subtitleLanguages,
    subtitleUrls,
  };
}

export function decodeBase64Png(raw: string): Blob {
  const prefix = 'base64,';
  const marker = raw.indexOf(prefix);
  const clean = marker >= 0 ? raw.slice(marker + prefix.length) : raw;
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: 'image/png' });
}
