import type { SyntheticEvent } from 'react';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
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
});
