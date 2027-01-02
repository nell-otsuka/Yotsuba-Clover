import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlaybackInfo } from '../../../api/playbackApi';
import { playbackApi } from '../../../api/playbackApi';
import type { NativePlayerBridge, NativePlayerEvent } from '../../../utils/nativePlayer';
import { NativeVideoViewport } from '../NativeVideoViewport';

function makeInfo(id: string, durationSec = 1400, resumeSec = 0): PlaybackInfo {
  return {
    itemId: id,
    mediaSourceId: `ms-${id}`,
    title: `Episode ${id}`,
    durationSec,
    resumeSec,
    directUrl: `/api/playback/proxy/stream/${id}`,
    hlsBaseUrl: `/api/playback/proxy/hls/${id}/master.m3u8`,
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
        label: 'English',
        isDefault: true,
        trackInFile: 1,
        vttUrl: `/api/sub/${id}/3`,
      },
    ],
    intro: null,
    outro: null,
    trickplay: null,
  };
}

function createMockBridge() {
  const listeners = new Set<(event: NativePlayerEvent) => void>();
  const bridge: NativePlayerBridge = {
    capabilities: { pip: true, fullscreen: true, screenshot: true, switchServer: true },
    open: vi.fn().mockResolvedValue(undefined),
    setPaused: vi.fn().mockResolvedValue(undefined),
    seek: vi.fn().mockResolvedValue(undefined),
    setSpeed: vi.fn().mockResolvedValue(undefined),
    setVolume: vi.fn().mockResolvedValue(undefined),
    setAudioTrack: vi.fn().mockResolvedValue(undefined),
    setSubtitleTrack: vi.fn().mockResolvedValue(undefined),
    setSubtitleScale: vi.fn().mockResolvedValue(undefined),
    setViewportRect: vi.fn().mockResolvedValue(undefined),
    setFullscreen: vi.fn().mockResolvedValue(undefined),
    enterPip: vi.fn().mockResolvedValue(undefined),
    captureFrame: vi.fn().mockResolvedValue(null),
    close: vi.fn().mockResolvedValue(undefined),
    subscribe: vi.fn((listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }),
  };
  return {
    bridge,
    emit: (event: NativePlayerEvent) => {
      for (const listener of listeners) listener(event);
    },
  };
}

function baseCallbacks() {
  return {
    onPipChange: vi.fn(),
    onTogglePlay: vi.fn(),
    onToggleFullscreen: vi.fn(),
    onTimeUpdate: vi.fn(),
    onDurationChange: vi.fn(),
    onBufferedChange: vi.fn(),
    onPlayingStateChange: vi.fn(),
    onViewerPause: vi.fn(),
    onLoadingChange: vi.fn(),
    onSpinnerChange: vi.fn(),
    onFailedChange: vi.fn(),
    onEnded: vi.fn(),
    saveProgress: vi.fn().mockResolvedValue(undefined),
  };
}

describe('NativeVideoViewport', () => {
  afterEach(() => {
    cleanup();
    delete document.documentElement.dataset.nativeVideo;
    vi.restoreAllMocks();
  });

  it('opens stream, sets transparent marker, syncs commands, and cleans up on unmount', async () => {
    vi.spyOn(playbackApi, 'getNativeSource').mockResolvedValue({
      streamPath: '/api/playback/native-stream/ticket-a',
    });
    const { bridge } = createMockBridge();
    const callbacks = baseCallbacks();
    const info = makeInfo('ep-1', 1400, 90);
    const pipToggleRef = { current: null as (() => void) | null };

    const { rerender, unmount } = render(
      <NativeVideoViewport
        bridge={bridge}
        isAnime
        subtitleLanguages="en,eng"
        source={{
          playbackInfo: info,
          loadingStream: false,
          fallbackImage: '/poster.jpg',
          selectedAudioIndex: 1,
          quality: 'original',
        }}
        playback={{
          isPlaying: true,
          controlsVisible: true,
          volume: 80,
          muted: false,
          playbackRate: 1,
          theaterMode: false,
          isFullscreen: false,
          touch: false,
          playLock: null,
          seekRequest: null,
        }}
        subtitles={{
          selectedSubtitle: info.subtitleTracks[0],
          subtitleSize: 'normal',
          keepHonorifics: true,
          keepSoundDescriptions: true,
        }}
        callbacks={callbacks}
        refs={{ pipToggleRef }}
      />
    );

    expect(document.documentElement.dataset.nativeVideo).toBe('active');
    await waitFor(() => expect(bridge.open).toHaveBeenCalledTimes(1));
    expect(bridge.open).toHaveBeenCalledWith(
      expect.objectContaining({
        generation: 1,
        startSec: 90,
        audioTrack: 1,
        subtitleTrack: 1,
        subtitleScale: 1.0,
      })
    );
    expect(bridge.setViewportRect).toHaveBeenCalled();

    pipToggleRef.current?.();
    expect(bridge.enterPip).toHaveBeenCalledTimes(1);

    rerender(
      <NativeVideoViewport
        bridge={bridge}
        isAnime
        subtitleLanguages="en,eng"
        source={{
          playbackInfo: info,
          loadingStream: false,
          fallbackImage: '/poster.jpg',
          selectedAudioIndex: 2,
          quality: 'original',
        }}
        playback={{
          isPlaying: false,
          controlsVisible: true,
          volume: 50,
          muted: true,
          playbackRate: 1.5,
          theaterMode: false,
          isFullscreen: false,
          touch: false,
          playLock: null,
          seekRequest: { sec: 240, nonce: 1, save: true },
        }}
        subtitles={{
          selectedSubtitle: null,
          subtitleSize: 'large',
          keepHonorifics: true,
          keepSoundDescriptions: true,
        }}
        callbacks={callbacks}
        refs={{ pipToggleRef }}
      />
    );

    expect(bridge.setPaused).toHaveBeenCalledWith(true);
    expect(bridge.setSpeed).toHaveBeenCalledWith(1.5);
    expect(bridge.setVolume).toHaveBeenCalledWith(50, true);
    expect(bridge.setAudioTrack).toHaveBeenCalledWith(2);
    expect(bridge.setSubtitleTrack).toHaveBeenCalledWith({ mode: 'off' });
    expect(bridge.setSubtitleScale).toHaveBeenCalledWith(1.25);
    expect(bridge.seek).toHaveBeenCalledWith(240);

    unmount();
    expect(document.documentElement.dataset.nativeVideo).toBeUndefined();
    expect(bridge.close).toHaveBeenCalledTimes(1);
    expect(bridge.setViewportRect).toHaveBeenLastCalledWith({
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      dpr: 1,
      visible: false,
    });
    expect(callbacks.saveProgress).toHaveBeenCalled();
  });

  it('ignores stale generation events, enforces playLock, and handles eof / early stop', async () => {
    vi.spyOn(playbackApi, 'getNativeSource').mockResolvedValue({
      streamPath: '/api/playback/native-stream/ticket-b',
    });
    const { bridge, emit } = createMockBridge();
    const callbacks = baseCallbacks();
    const info = makeInfo('ep-2', 1400, 0);

    render(
      <NativeVideoViewport
        bridge={bridge}
        isAnime
        subtitleLanguages="en"
        source={{
          playbackInfo: info,
          loadingStream: false,
          fallbackImage: '/poster.jpg',
          selectedAudioIndex: 1,
          quality: 'original',
        }}
        playback={{
          isPlaying: false,
          controlsVisible: true,
          volume: 100,
          muted: false,
          playbackRate: 1,
          theaterMode: false,
          isFullscreen: false,
          touch: false,
          playLock: 'Only the host can start playback',
          seekRequest: null,
        }}
        subtitles={{
          selectedSubtitle: null,
          subtitleSize: 'normal',
          keepHonorifics: true,
          keepSoundDescriptions: true,
        }}
        callbacks={callbacks}
      />
    );

    await waitFor(() => expect(bridge.open).toHaveBeenCalledTimes(1));

    act(() => {
      emit({
        type: 'state',
        state: { generation: 99, timeSec: 500, paused: true, buffering: false, eof: false },
      });
    });
    expect(callbacks.onTimeUpdate).not.toHaveBeenCalled();

    act(() => {
      emit({
        type: 'state',
        state: { generation: 1, timeSec: 12, paused: false, buffering: false, eof: false },
      });
    });
    expect(bridge.setPaused).toHaveBeenCalledWith(true);
    expect(callbacks.onTimeUpdate).not.toHaveBeenCalled();

    act(() => {
      emit({ type: 'viewerPause', paused: false, positionSec: 12 });
    });
    expect(callbacks.onViewerPause).not.toHaveBeenCalled();

    act(() => {
      emit({
        type: 'state',
        state: { generation: 1, timeSec: 200, durationSec: 1400, paused: true, buffering: false, eof: true },
      });
    });
    expect(callbacks.onEnded).not.toHaveBeenCalled();
    expect(screen.getByText('The Video Stopped Early')).toBeInTheDocument();
  });

  it('calls onEnded when eof arrives near the end of the episode', async () => {
    vi.spyOn(playbackApi, 'getNativeSource').mockResolvedValue({
      streamPath: '/api/playback/native-stream/ticket-c',
    });
    const { bridge, emit } = createMockBridge();
    const callbacks = baseCallbacks();
    const info = makeInfo('ep-3', 1400, 0);

    render(
      <NativeVideoViewport
        bridge={bridge}
        isAnime
        subtitleLanguages="en"
        source={{
          playbackInfo: info,
          loadingStream: false,
          fallbackImage: '/poster.jpg',
          selectedAudioIndex: 1,
          quality: 'original',
        }}
        playback={{
          isPlaying: true,
          controlsVisible: true,
          volume: 100,
          muted: false,
          playbackRate: 1,
          theaterMode: false,
          isFullscreen: false,
          touch: false,
          playLock: null,
          seekRequest: null,
        }}
        subtitles={{
          selectedSubtitle: null,
          subtitleSize: 'normal',
          keepHonorifics: true,
          keepSoundDescriptions: true,
        }}
        callbacks={callbacks}
      />
    );

    await waitFor(() => expect(bridge.open).toHaveBeenCalledTimes(1));

    act(() => {
      emit({
        type: 'state',
        state: { generation: 1, timeSec: 1398, durationSec: 1400, paused: true, buffering: false, eof: true },
      });
    });
    expect(callbacks.onEnded).toHaveBeenCalledWith('ep-3');
  });
});
