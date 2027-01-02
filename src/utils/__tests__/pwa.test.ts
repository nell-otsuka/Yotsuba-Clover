import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerServiceWorker, SW_UPDATE_MIN_INTERVAL_MS } from '../pwa';

describe('registerServiceWorker', () => {
  const originalServiceWorker = navigator.serviceWorker;

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    Object.defineProperty(navigator, 'serviceWorker', {
      value: originalServiceWorker,
      configurable: true,
    });
    delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    delete (window as { __YOTSUBA_NATIVE_PLAYER__?: unknown }).__YOTSUBA_NATIVE_PLAYER__;
  });

  function mockServiceWorker() {
    const update = vi.fn().mockResolvedValue(undefined);
    const register = vi.fn().mockResolvedValue({ update });
    Object.defineProperty(navigator, 'serviceWorker', {
      value: { register },
      configurable: true,
    });
    Object.defineProperty(document, 'readyState', {
      value: 'complete',
      configurable: true,
    });
    return { register, update };
  }

  it('registers /sw.js with updateViaCache none and throttles visibility updates', async () => {
    vi.useFakeTimers();
    const { register, update } = mockServiceWorker();

    registerServiceWorker({ isDev: false });
    await Promise.resolve();

    expect(register).toHaveBeenCalledWith('/sw.js', { updateViaCache: 'none' });

    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(update).not.toHaveBeenCalled();

    vi.advanceTimersByTime(SW_UPDATE_MIN_INTERVAL_MS + 1000);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(update).toHaveBeenCalledTimes(1);

    document.dispatchEvent(new Event('visibilitychange'));
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('skips registration in dev mode', () => {
    const { register } = mockServiceWorker();
    registerServiceWorker({ isDev: true });
    expect(register).not.toHaveBeenCalled();
  });

  it('skips registration inside Tauri', () => {
    const { register } = mockServiceWorker();
    (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
    registerServiceWorker({ isDev: false });
    expect(register).not.toHaveBeenCalled();
  });

  it('skips registration when nativePlayer bridge is present', () => {
    const { register } = mockServiceWorker();
    (window as { __YOTSUBA_NATIVE_PLAYER__?: unknown }).__YOTSUBA_NATIVE_PLAYER__ = {};
    registerServiceWorker({ isDev: false });
    expect(register).not.toHaveBeenCalled();
  });
});
