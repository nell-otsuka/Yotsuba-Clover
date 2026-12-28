import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { playbackApi } from '../../api/playbackApi';
import { mpvScreen } from '../../utils/tauriDesktop';
import type { MpvScreenOptions } from '../useMpvScreen';
import { shouldApplyMpvSeek, useMpvScreen } from '../useMpvScreen';

function createOptions(itemId: string | null): MpvScreenOptions {
  return {
    itemId, title: 'Sample Show', startSec: 0, durationSec: 1440, tracks: null, inRoom: false,
    isPlaying: true, roomSpeed: null, seekRequest: null, messages: [], positionRef: { current: null },
    onTime: vi.fn(), onViewerPause: vi.fn(() => null), onViewerSeek: vi.fn(), onLoading: vi.fn(),
    onEnded: vi.fn(), onClosed: vi.fn(), onFailed: vi.fn(), onLost: vi.fn(),
    saveProgress: vi.fn(() => Promise.resolve()),
  };
}

describe('useMpvScreen', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('closes a window that opens after its video was left, unless the next one takes it over', async () => {
    vi.spyOn(playbackApi, 'getNativeSource').mockResolvedValue({ streamPath: '/stream' });
    let finishOpening = () => {};
    vi.spyOn(mpvScreen, 'open').mockImplementation(
      () => new Promise<void>((resolve) => { finishOpening = resolve; })
    );
    const close = vi.spyOn(mpvScreen, 'close').mockResolvedValue(undefined);

    const view = renderHook((props: MpvScreenOptions) => useMpvScreen(props), { initialProps: createOptions('ep-1') });
    await act(async () => {});
    const openFirst = finishOpening;
    view.rerender(createOptions('ep-2'));
    await act(async () => openFirst());
    expect(close).not.toHaveBeenCalled();

    const openSecond = finishOpening;
    view.rerender(createOptions(null));
    await act(async () => openSecond());
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('clears loading state when unmounted while MPV is buffering', async () => {
    vi.useFakeTimers();
    vi.spyOn(playbackApi, 'getNativeSource').mockResolvedValue({ streamPath: '/stream' });
    vi.spyOn(mpvScreen, 'open').mockResolvedValue(undefined);
    vi.spyOn(mpvScreen, 'close').mockResolvedValue(undefined);
    vi.spyOn(mpvScreen, 'apply').mockResolvedValue(undefined);
    vi.spyOn(mpvScreen, 'state').mockResolvedValue({
      position: 10, paused: false, loading: true, ended: false,
    });

    const options = createOptions('ep-1');
    const view = renderHook((props: MpvScreenOptions) => useMpvScreen(props), { initialProps: options });
    await act(async () => {});
    await act(async () => {
      vi.advanceTimersByTime(250);
    });
    expect(options.onLoading).toHaveBeenCalledWith(true);

    view.unmount();
    expect(options.onLoading).toHaveBeenLastCalledWith(false);
  });
});

describe('shouldApplyMpvSeek', () => {
  it('waits until MPV is ready and ignores missing or already-applied nonces', () => {
    expect(shouldApplyMpvSeek(false, { sec: 120, nonce: 2 }, undefined)).toBe(false);
    expect(shouldApplyMpvSeek(true, null, undefined)).toBe(false);
    expect(shouldApplyMpvSeek(true, { sec: 120, nonce: 3 }, 3)).toBe(false);
  });

  it('applies monotonic seeks across episode resets when appliedNonce clears to undefined', () => {
    // Episode 1 starts with pre-MPV seek nonce 3 already baked into startSec.
    expect(shouldApplyMpvSeek(true, { sec: 90, nonce: 3 }, 3)).toBe(false);
    // Next user seek uses a higher monotonic nonce.
    expect(shouldApplyMpvSeek(true, { sec: 150, nonce: 4 }, 3)).toBe(true);
    // After switching items, appliedNonce resets to undefined so even nonce 1 applies.
    expect(shouldApplyMpvSeek(true, { sec: 45, nonce: 1 }, undefined)).toBe(true);
    expect(shouldApplyMpvSeek(true, { sec: 45, nonce: 5 }, undefined)).toBe(true);
  });
});
