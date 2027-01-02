import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlaybackInfo } from '../../api/playbackApi';
import type { NativePlayerBridge } from '../nativePlayer';
import {
  buildNativeOpenRequest,
  canSwitchServer,
  decodeBase64Png,
  resolveNativeSubtitleSpec,
  subtitleSizeToMpvScale,
  switchServer,
  usesWindowFullscreen,
} from '../nativePlayer';

const BASE_INFO: PlaybackInfo = {
  itemId: 'jf-10',
  mediaSourceId: 'ms-10',
  title: 'Test Episode',
  durationSec: 1400,
  resumeSec: 120,
  directUrl: '/api/playback/proxy/stream/jf-10',
  hlsBaseUrl: '/api/playback/proxy/hls/jf-10/master.m3u8',
  qualities: [],
  audioTracks: [
    { index: 1, language: 'jpn', codec: 'flac', label: 'Japanese', isDefault: true, trackInFile: 1 },
    { index: 2, language: 'eng', codec: 'aac', label: 'English', isDefault: false, trackInFile: 2 },
  ],
  subtitlesInFile: 1,
  subtitleTracks: [
    {
      index: 3,
      language: 'eng',
      codec: 'ass',
      label: 'English Full',
      isDefault: true,
      trackInFile: 1,
      vttUrl: '/api/sub/3',
    },
    {
      index: 4,
      language: 'eng',
      codec: 'srt',
      label: 'English External',
      isDefault: false,
      isExternal: true,
      vttUrl: '/api/sub/4',
    },
  ],
  intro: null,
  outro: null,
  trickplay: null,
};

function makeBridge(overrides: Partial<NativePlayerBridge> = {}): NativePlayerBridge {
  return {
    capabilities: { pip: false, fullscreen: false, screenshot: false },
    open: vi.fn(),
    setPaused: vi.fn(),
    seek: vi.fn(),
    setSpeed: vi.fn(),
    setVolume: vi.fn(),
    setAudioTrack: vi.fn(),
    setSubtitleTrack: vi.fn(),
    setSubtitleScale: vi.fn(),
    setViewportRect: vi.fn(),
    close: vi.fn(),
    subscribe: vi.fn(() => () => {}),
    ...overrides,
  };
}

describe('nativePlayer helpers', () => {
  afterEach(() => {
    delete (window as { __YOTSUBA_NATIVE_PLAYER__?: NativePlayerBridge }).__YOTSUBA_NATIVE_PLAYER__;
    vi.restoreAllMocks();
  });

  it('maps subtitle size presets to mpv scale factors', () => {
    expect(subtitleSizeToMpvScale('small')).toBe(0.85);
    expect(subtitleSizeToMpvScale('normal')).toBe(1.0);
    expect(subtitleSizeToMpvScale('large')).toBe(1.25);
    expect(subtitleSizeToMpvScale('xlarge')).toBe(1.5);
  });

  it('resolves subtitle specs for off, embedded, and external tracks', () => {
    expect(resolveNativeSubtitleSpec(BASE_INFO, null)).toEqual({ mode: 'off' });
    expect(resolveNativeSubtitleSpec(BASE_INFO, BASE_INFO.subtitleTracks[0])).toEqual({
      mode: 'embedded',
      trackIndex: 1,
    });
    expect(resolveNativeSubtitleSpec(BASE_INFO, BASE_INFO.subtitleTracks[1])).toEqual({
      mode: 'embedded',
      trackIndex: 2,
    });
  });

  it('builds absolute stream and subtitle URLs with mapped track numbers', () => {
    const req = buildNativeOpenRequest({
      generation: 3,
      origin: 'http://media.example.test:5175',
      streamPath: '/api/playback/native-stream/ticket-1',
      info: BASE_INFO,
      startSec: 45,
      paused: false,
      volume: 80,
      muted: false,
      speed: 1.25,
      isAnime: true,
      selectedAudioIndex: 2,
      selectedSubtitle: BASE_INFO.subtitleTracks[1],
      subtitleSize: 'large',
      subtitleLanguages: 'en,eng',
    });

    expect(req.generation).toBe(3);
    expect(req.streamUrl).toBe('http://media.example.test:5175/api/playback/native-stream/ticket-1');
    expect(req.audioTrack).toBe(2);
    expect(req.subtitleTrack).toBe(2);
    expect(req.subtitlesOff).toBe(false);
    expect(req.subtitleScale).toBe(1.25);
    expect(req.subtitleUrls).toEqual([
      'http://media.example.test:5175/api/playback/native-stream/ticket-1/sub/4/English-External.vtt',
    ]);
  });

  it('decodes raw and data-URL base64 PNG strings into image/png blobs', async () => {
    const raw = btoa('PNGDATA');
    const blobA = decodeBase64Png(raw);
    const blobB = decodeBase64Png(`data:image/png;base64,${raw}`);
    expect(blobA.type).toBe('image/png');
    expect(blobB.type).toBe('image/png');
    expect(blobA.size).toBe(7);
    expect(blobB.size).toBe(7);
  });

  it('delegates fullscreen and server picker capabilities to the native bridge', async () => {
    const openServerPicker = vi.fn().mockResolvedValue(undefined);
    expect(usesWindowFullscreen()).toBe(false);
    expect(canSwitchServer()).toBe(false);

    (window as { __YOTSUBA_NATIVE_PLAYER__?: NativePlayerBridge }).__YOTSUBA_NATIVE_PLAYER__ =
      makeBridge({
        capabilities: { pip: true, fullscreen: true, screenshot: true, switchServer: true },
        openServerPicker,
      });

    expect(usesWindowFullscreen()).toBe(true);
    expect(canSwitchServer()).toBe(true);
    await switchServer();
    expect(openServerPicker).toHaveBeenCalledTimes(1);
  });
});
