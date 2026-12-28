import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ORIGINAL_QUALITY } from '../../utils/videoQuality';

type HlsHandler = (event: string, data: Record<string, unknown>) => void;

const hls = vi.hoisted(() => ({ instances: [] as unknown[] }));

vi.mock('hls.js', () => {
  class FakeHls {
    static isSupported = () => true;
    static Events = { MANIFEST_PARSED: 'parsed', ERROR: 'error' };
    static ErrorTypes = { NETWORK_ERROR: 'network', MEDIA_ERROR: 'media' };
    static ErrorDetails = { MANIFEST_INCOMPATIBLE_CODECS_ERROR: 'codecs' };
    handlers = new Map<string, HlsHandler>();
    destroy = vi.fn();
    loadSource = vi.fn();
    attachMedia = vi.fn();
    recoverMediaError = vi.fn();
    constructor(public config: { startPosition: number }) {
      hls.instances.push(this);
    }
    on(event: string, handler: HlsHandler) {
      this.handlers.set(event, handler);
    }
    emit(event: string, data: Record<string, unknown> = {}) {
      this.handlers.get(event)?.(event, data);
    }
  }
  return { default: FakeHls };
});

import { playbackApi } from '../../api/playbackApi';
import { useVideoStream } from '../useVideoStream';
import type { UseVideoStreamOptions, VideoStreamRefs } from '../useVideoStream';
import { STREAM_RETRIES, STREAM_RETRY_MS } from '../videoStreamAttach';
import { createPlaybackInfo } from './watchFixtures';

interface FakeHlsInstance {
  config: { startPosition: number };
  destroy: ReturnType<typeof vi.fn>;
  loadSource: ReturnType<typeof vi.fn>;
  recoverMediaError: ReturnType<typeof vi.fn>;
  emit: (event: string, data?: Record<string, unknown>) => void;
}

const instances = hls.instances as FakeHlsInstance[];
const NETWORK_ERROR = { fatal: true, type: 'network', details: 'fragLoadError' };

function createRefs(): VideoStreamRefs {
  return {
    isPlayingRef: { current: false },
    lastTimeRef: { current: 0 },
    resumeAppliedRef: { current: false },
    pendingSeekRef: { current: null },
    initialSeekSecRef: { current: null },
    reportedRef: { current: null },
    failuresRef: { current: 0 },
  };
}

function setup(patch: Partial<UseVideoStreamOptions> = {}) {
  const video = document.createElement('video');
  video.load = vi.fn();
  video.play = vi.fn(() => Promise.resolve());
  const refs = createRefs();
  const options: UseVideoStreamOptions = {
    videoRef: { current: video },
    playbackInfo: createPlaybackInfo({ resumeSec: 600 }),
    loadingStream: false,
    isPlaying: false,
    touch: false,
    buffering: false,
    setBuffering: vi.fn(),
    quality: '720p',
    selectedSubtitle: null,
    refs,
    onPlayingStateChange: vi.fn(),
    ...patch,
  };
  const view = renderHook((props: UseVideoStreamOptions) => useVideoStream(props), { initialProps: options });
  return { video, refs, options, view };
}

describe('useVideoStream', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    instances.length = 0;
  });
  afterEach(() => vi.useRealTimers());

  it('ends the broken connection before it tries again, and only once', () => {
    const { refs } = setup();
    act(() => {
      instances[0].emit('error', NETWORK_ERROR);
      instances[0].emit('error', NETWORK_ERROR);
    });
    expect(instances[0].destroy).toHaveBeenCalledTimes(1);
    expect(refs.failuresRef.current).toBe(1);

    act(() => vi.advanceTimersByTime(STREAM_RETRY_MS));
    expect(instances).toHaveLength(2);
    expect(instances[0].destroy).toHaveBeenCalledTimes(1);

    act(() => vi.advanceTimersByTime(STREAM_RETRY_MS * 2));
    expect(instances).toHaveLength(2);
  });

  it('forgets the error of the last video once there is none', () => {
    const { view, options } = setup();
    act(() => instances[0].emit('error', { ...NETWORK_ERROR, response: { code: 404 } }));
    expect(view.result.current.playError).not.toBeNull();

    view.rerender({ ...options, playbackInfo: null });
    expect(view.result.current.playError).toBeNull();
  });

  it('starts where the room is when that arrives before the video', () => {
    const { refs, options, view } = setup({ playbackInfo: null });
    refs.pendingSeekRef.current = 900;
    view.rerender({ ...options, playbackInfo: createPlaybackInfo({ resumeSec: 600 }) });
    expect(instances[0].config.startPosition).toBe(900);
    expect(refs.lastTimeRef.current).toBe(900);
  });

  it('keeps a room position near the start over the saved one', () => {
    const { video, refs, options, view } = setup({ playbackInfo: null });
    refs.pendingSeekRef.current = 0;
    view.rerender({ ...options, playbackInfo: createPlaybackInfo({ resumeSec: 600 }) });
    act(() => instances[0].emit('parsed'));
    expect(instances[0].config.startPosition).toBe(-1);
    expect(video.currentTime).toBe(0);
    expect(refs.pendingSeekRef.current).toBeNull();
  });

  it('applies a jump made while the first part still loads, and only once', () => {
    const { video, refs, options, view } = setup();
    act(() => instances[0].emit('parsed'));
    refs.pendingSeekRef.current = 900;
    act(() => void video.dispatchEvent(new Event('loadedmetadata')));
    expect(video.currentTime).toBe(900);
    expect(refs.pendingSeekRef.current).toBeNull();

    refs.lastTimeRef.current = 1200;
    view.rerender({ ...options, quality: '480p' });
    expect(instances[1].config.startPosition).toBe(1200);
  });

  it('plays the file itself when no conversion fits the browser', () => {
    const canPlay = vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('');
    const { video } = setup();
    act(() => instances[0].emit('error', { fatal: true, type: 'media', details: 'codecs' }));
    act(() => instances[0].emit('error', { fatal: true, type: 'other', details: 'codecs' }));
    expect(instances[0].destroy).toHaveBeenCalled();
    expect(video.getAttribute('src')).toBe(createPlaybackInfo().directUrl);
    canPlay.mockRestore();
  });

  it('converts only the file that could not be played directly', () => {
    vi.stubGlobal('MediaError', { MEDIA_ERR_NETWORK: 2 });
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('probably');
    const info = createPlaybackInfo();
    const { video, view, options } = setup({ playbackInfo: info, quality: ORIGINAL_QUALITY });
    expect(view.result.current.shouldDirectPlay).toBe(true);
    act(() => void video.dispatchEvent(new Event('error')));
    expect(view.result.current.shouldDirectPlay).toBe(false);

    instances.length = 0;
    view.rerender({ ...options, playbackInfo: { ...info, itemId: 'ep-2', mediaSourceId: 'src-2' } });
    expect(view.result.current.shouldDirectPlay).toBe(true);
    expect(instances).toHaveLength(0);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('gives up after a few lost connections, until the viewer or the network tries again', () => {
    const onFailedChange = vi.fn();
    const onLoadingChange = vi.fn();
    const { view } = setup({ onFailedChange, onLoadingChange });
    for (let i = 0; i <= STREAM_RETRIES; i += 1) {
      expect(view.result.current.playError).toBeNull();
      act(() => instances[i].emit('error', NETWORK_ERROR));
      act(() => vi.advanceTimersByTime(STREAM_RETRY_MS));
    }
    expect(instances).toHaveLength(STREAM_RETRIES + 1);
    expect(view.result.current.playError).not.toBeNull();
    expect(onFailedChange).toHaveBeenLastCalledWith(true);
    expect(onLoadingChange).toHaveBeenLastCalledWith(true);

    act(() => void window.dispatchEvent(new Event('online')));
    expect(instances).toHaveLength(STREAM_RETRIES + 2);
    expect(view.result.current.playError).toBeNull();
  });

  it('does not repeat a request the server refused, and checks a lost sign-in', () => {
    const getInfo = vi.spyOn(playbackApi, 'getInfo').mockResolvedValue(createPlaybackInfo());
    const { view } = setup();
    act(() => instances[0].emit('error', { ...NETWORK_ERROR, response: { code: 401 } }));
    act(() => vi.advanceTimersByTime(STREAM_RETRY_MS));
    expect(view.result.current.playError).not.toBeNull();
    expect(instances).toHaveLength(1);
    expect(getInfo).toHaveBeenCalledWith('ep-1');
    getInfo.mockRestore();
  });

  it('repairs a broken picture a few times before it plays the file itself', () => {
    const { video } = setup();
    const mediaError = { fatal: true, type: 'media', details: 'bufferAppendError' };
    for (let i = 0; i < STREAM_RETRIES; i += 1) act(() => instances[0].emit('error', mediaError));
    expect(instances[0].recoverMediaError).toHaveBeenCalledTimes(STREAM_RETRIES);
    expect(instances[0].destroy).not.toHaveBeenCalled();
    act(() => instances[0].emit('error', mediaError));
    expect(instances[0].destroy).toHaveBeenCalledTimes(1);
    expect(video.getAttribute('src')).toBe(createPlaybackInfo().directUrl);
  });

  it('leaves errors alone that hls.js handles itself', () => {
    const { refs } = setup();
    act(() => instances[0].emit('error', { ...NETWORK_ERROR, fatal: false }));
    expect(instances[0].destroy).not.toHaveBeenCalled();
    expect(refs.failuresRef.current).toBe(0);
  });

  describe('with a file the browser can play', () => {
    beforeEach(() => {
      vi.stubGlobal('MediaError', { MEDIA_ERR_NETWORK: 2 });
      vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('probably');
    });
    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    });

    it('continues at the saved position and plays', () => {
      const { video, refs } = setup({ quality: ORIGINAL_QUALITY });
      refs.isPlayingRef.current = true;
      act(() => void video.dispatchEvent(new Event('loadedmetadata')));
      expect(video.currentTime).toBe(600);
      expect(video.play).toHaveBeenCalled();
    });

    it('starts at a jump made meanwhile instead', () => {
      const { video, refs } = setup({ quality: ORIGINAL_QUALITY });
      refs.pendingSeekRef.current = 30;
      act(() => void video.dispatchEvent(new Event('loadedmetadata')));
      expect(video.currentTime).toBe(30);
      expect(refs.pendingSeekRef.current).toBeNull();
    });

    it('loads the same file again after a lost connection, from where it was', () => {
      const { video, refs, view } = setup({ quality: ORIGINAL_QUALITY });
      refs.lastTimeRef.current = 900;
      Object.defineProperty(video, 'error', { value: { code: 2 }, configurable: true });
      act(() => void video.dispatchEvent(new Event('error')));
      act(() => vi.advanceTimersByTime(STREAM_RETRY_MS));
      expect(view.result.current.shouldDirectPlay).toBe(true);
      expect(instances).toHaveLength(0);
      act(() => void video.dispatchEvent(new Event('loadedmetadata')));
      expect(video.currentTime).toBe(900);
    });

    it('takes the file off the video when the player closes', () => {
      const { video, view } = setup({ quality: ORIGINAL_QUALITY });
      expect(video.getAttribute('src')).toBe(createPlaybackInfo().directUrl);
      view.unmount();
      expect(video.hasAttribute('src')).toBe(false);
      expect(video.load).toHaveBeenCalled();
    });
  });
});
