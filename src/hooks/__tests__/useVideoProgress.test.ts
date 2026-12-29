import type { SyntheticEvent } from 'react';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UseVideoProgressOptions } from '../useVideoProgress';
import { useVideoProgress } from '../useVideoProgress';
import { createPlaybackInfo } from './watchFixtures';

function setup(patch: Partial<UseVideoProgressOptions> = {}) {
  const video = document.createElement('video');
  video.pause = vi.fn();
  const options: UseVideoProgressOptions = {
    videoRef: { current: video },
    playbackInfo: createPlaybackInfo(),
    isPlaying: true,
    playLock: null,
    seekRequest: null,
    saveProgress: vi.fn(() => Promise.resolve()),
    onPlayingStateChange: vi.fn(),
    onTimeUpdate: vi.fn(),
    onDurationChange: vi.fn(),
    onBufferedChange: vi.fn(),
    onEnded: vi.fn(),
    ...patch,
  };
  const view = renderHook(() => useVideoProgress(options));
  const event = (state: Partial<HTMLVideoElement> = {}) => {
    for (const [key, value] of Object.entries(state)) {
      Object.defineProperty(video, key, { value, configurable: true, writable: true });
    }
    return { currentTarget: video } as unknown as SyntheticEvent<HTMLVideoElement>;
  };
  return { video, options, view, event };
}

describe('useVideoProgress', () => {
  afterEach(() => vi.useRealTimers());

  it('goes on playing when changing the source pauses an empty video', () => {
    const { options, view, event } = setup();
    act(() => view.result.current.handlers.onPause(event({ readyState: 0, currentTime: 0 })));
    expect(options.onPlayingStateChange).not.toHaveBeenCalled();
    expect(options.saveProgress).not.toHaveBeenCalled();
  });

  it('saves where the viewer paused', () => {
    const { options, view, event } = setup();
    act(() => view.result.current.handlers.onPause(event({ readyState: 4, currentTime: 240 })));
    expect(options.onPlayingStateChange).toHaveBeenCalledWith(false);
    expect(options.saveProgress).toHaveBeenCalledWith(
      expect.objectContaining({ itemId: 'ep-1', positionSec: 240, isPaused: true, stopped: false })
    );
  });

  it('tells the room when media keys pause or start the video, but not what the page did itself', () => {
    const onViewerPause = vi.fn();
    const { options, view, event } = setup({ onViewerPause });
    act(() => view.result.current.handlers.onPause(event({ readyState: 4, currentTime: 240, paused: true })));
    expect(onViewerPause).toHaveBeenLastCalledWith(true, 240);

    options.isPlaying = false;
    view.rerender();
    act(() => view.result.current.handlers.onPause(event()));
    expect(onViewerPause).toHaveBeenCalledTimes(1);
    act(() => view.result.current.handlers.onPlaying(event({ paused: false })));
    expect(onViewerPause).toHaveBeenLastCalledWith(false, 240);

    options.isPlaying = true;
    view.rerender();
    act(() => view.result.current.handlers.onPlaying(event()));
    vi.mocked(options.onPlayingStateChange).mockClear();
    act(() => view.result.current.handlers.onPause(event({ paused: true, ended: true })));
    expect(onViewerPause).toHaveBeenCalledTimes(2);
    // The next episode would start paused for the whole room
    expect(options.onPlayingStateChange).not.toHaveBeenCalled();
  });

  it('stops a video that media keys started while the room waits', () => {
    const { video, options, view, event } = setup({ isPlaying: false, playLock: 'Waiting for Rin to be ready' });
    act(() => view.result.current.handlers.onPlaying(event()));
    expect(video.pause).toHaveBeenCalled();
    expect(options.onPlayingStateChange).not.toHaveBeenCalled();
  });

  it('forgets a waiting jump once a newer one is made', () => {
    const { options, view, event } = setup();
    view.result.current.refs.pendingSeekRef.current = 100;
    event({ readyState: 4 });
    options.seekRequest = { sec: 500, nonce: 1 };
    view.rerender();
    expect(view.result.current.refs.pendingSeekRef.current).toBeNull();
  });

  it('lets the room itself start the video', () => {
    const { video, options, view, event } = setup({ isPlaying: true, playLock: 'Waiting for Rin to be ready' });
    act(() => view.result.current.handlers.onPlaying(event()));
    expect(video.pause).not.toHaveBeenCalled();
    expect(options.onPlayingStateChange).toHaveBeenCalledWith(true);
  });

  it('jumps in a loaded video and saves that, but not while the bar is dragged', () => {
    const { video, options, view, event } = setup();
    event({ readyState: 4 });
    options.seekRequest = { sec: 500, nonce: 1, save: false };
    view.rerender();
    expect(video.currentTime).toBe(500);
    expect(options.saveProgress).not.toHaveBeenCalled();

    options.seekRequest = { sec: 520, nonce: 2, save: true };
    view.rerender();
    expect(video.currentTime).toBe(520);
    expect(options.saveProgress).toHaveBeenCalledTimes(1);
    expect(options.saveProgress).toHaveBeenCalledWith(expect.objectContaining({ positionSec: 520, stopped: false }));
  });

  it('keeps a jump for a video that has not loaded yet', () => {
    const { options, view, event } = setup();
    event({ readyState: 0 });
    options.seekRequest = { sec: 500, nonce: 1 };
    view.rerender();
    expect(view.result.current.refs.pendingSeekRef.current).toBe(500);
  });

  it('saves every few seconds, but only while it plays', () => {
    vi.useFakeTimers();
    const { options, view, event } = setup();
    act(() => view.result.current.handlers.onTimeUpdate(event({ readyState: 4, currentTime: 60 })));
    act(() => vi.advanceTimersByTime(8000));
    expect(options.saveProgress).toHaveBeenCalledTimes(1);
    expect(options.saveProgress).toHaveBeenCalledWith(
      expect.objectContaining({ positionSec: 60, isPaused: false, stopped: false }), false
    );
    options.isPlaying = false;
    view.rerender();
    act(() => vi.advanceTimersByTime(16_000));
    expect(options.saveProgress).toHaveBeenCalledTimes(1);
  });

  it('saves once when the page closes, with a request that outlives it', () => {
    const { options, view, event } = setup();
    act(() => view.result.current.handlers.onTimeUpdate(event({ readyState: 4, currentTime: 60 })));
    window.dispatchEvent(new Event('pagehide'));
    window.dispatchEvent(new Event('pagehide'));
    view.unmount();
    expect(options.saveProgress).toHaveBeenCalledTimes(1);
    expect(options.saveProgress).toHaveBeenCalledWith(expect.objectContaining({ positionSec: 60, stopped: true }), true);
  });

  it('saves the last video when the next one starts, which begins without its time', () => {
    const { options, view, event } = setup();
    act(() => view.result.current.handlers.onTimeUpdate(event({ readyState: 4, currentTime: 60 })));
    options.playbackInfo = createPlaybackInfo({ itemId: 'ep-2', mediaSourceId: 'src-2' });
    view.rerender();
    expect(options.saveProgress).toHaveBeenCalledTimes(1);
    expect(options.saveProgress).toHaveBeenCalledWith(
      expect.objectContaining({ itemId: 'ep-1', positionSec: 60, stopped: true }), false
    );
    view.unmount();
    expect(options.saveProgress).toHaveBeenCalledTimes(1);
  });

  it('saves a finished video once', () => {
    const { options, view, event } = setup();
    act(() => view.result.current.handlers.onTimeUpdate(event({ readyState: 4, currentTime: 1439, duration: 1440 })));
    act(() => view.result.current.handlers.onEnded(event()));
    window.dispatchEvent(new Event('pagehide'));
    view.unmount();
    expect(options.onEnded).toHaveBeenCalledWith('ep-1');
    expect(options.saveProgress).toHaveBeenCalledTimes(1);
    expect(options.saveProgress).toHaveBeenCalledWith(expect.objectContaining({ positionSec: 1440, stopped: true }));
  });

  it('does not take the 0 of an emptied video for the time', () => {
    const { options, view, event } = setup();
    act(() => view.result.current.handlers.onTimeUpdate(event({ readyState: 4, currentTime: 60 })));
    act(() => view.result.current.handlers.onTimeUpdate(event({ readyState: 0, currentTime: 0 })));
    expect(options.onTimeUpdate).toHaveBeenCalledTimes(1);
    expect(view.result.current.refs.lastTimeRef.current).toBe(60);
  });

  it('clears loading state on unmount using the latest callback without re-firing on identity change', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { options, view } = setup({ onLoadingChange: first });
    act(() => view.result.current.handlers.onWaiting());
    expect(first).toHaveBeenCalledWith(true);

    options.onLoadingChange = second;
    view.rerender();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();

    view.unmount();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledWith(false);
  });

  it('records a seek to 0 for a newly switched item before its stream attaches', () => {
    const { options, view, event } = setup();
    event({ readyState: 4 });
    options.playbackInfo = createPlaybackInfo({ itemId: 'ep-2', mediaSourceId: 'src-2', resumeSec: 600 });
    options.seekRequest = { sec: 0, nonce: 1, save: false };
    view.rerender();
    expect(view.result.current.refs.initialSeekSecRef.current).toBe(0);
  });

  it('does not flush position 0 on unmount or pagehide after a save: false seek before playback starts', () => {
    const { options, view, event } = setup();
    event({ readyState: 4 });
    options.seekRequest = { sec: 0, nonce: 1, save: false };
    view.rerender();

    window.dispatchEvent(new Event('pagehide'));
    view.unmount();

    expect(options.saveProgress).not.toHaveBeenCalled();
  });

  it('clears loading state when playbackInfo transitions to null while mounted', () => {
    const onLoadingChange = vi.fn();
    const { options, view } = setup({ onLoadingChange });
    act(() => view.result.current.handlers.onWaiting());
    expect(onLoadingChange).toHaveBeenCalledWith(true);

    options.playbackInfo = null;
    view.rerender();

    expect(onLoadingChange).toHaveBeenCalledWith(false);
  });
});
