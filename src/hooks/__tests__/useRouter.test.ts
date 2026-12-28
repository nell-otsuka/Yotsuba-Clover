import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useRouter } from '../useRouter';

/** Opens the app the way a browser does, scrolled down to where it was left. */
function openApp(navType: NavigationTimingType, state: unknown, url = '/anime') {
  window.history.replaceState(state, '', url);
  window.history.scrollRestoration = 'auto';
  window.scrollTo(0, 500);
  vi.spyOn(window.performance, 'getEntriesByType').mockReturnValue([
    { type: navType } as PerformanceNavigationTiming,
  ]);
  return renderHook(() => useRouter()).result;
}

describe('useRouter', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(document, 'hidden');
  });

  it.each<NavigationTimingType>(['navigate', 'reload'])(
    'starts at the top on a %s, whatever was saved',
    (navType) => {
      const router = openApp(navType, { idx: 1, scrollY: 900 });
      expect(window.history.scrollRestoration).toBe('manual');
      expect(router.current.consumePendingScroll()).toBeNull();
      expect(window.history.state).toEqual({ idx: 1, scrollY: 0 });
      expect(window.scrollY).toBe(0);
    }
  );

  it('tells only once that the first address was unknown', () => {
    const router = openApp('navigate', null, '/no-such-page/at/all');
    expect(router.current.consumeFirstAddress()).toEqual({ isCanonical: false, isUnknown: true });
    expect(router.current.consumeFirstAddress()).toEqual({ isCanonical: true, isUnknown: false });
  });

  it('hands out the saved position once after Back or Forward from another site', () => {
    const router = openApp('back_forward', { idx: 1, scrollY: 900 });
    expect(router.current.consumePendingScroll()).toBe(900);
    expect(router.current.consumePendingScroll()).toBeNull();
    expect(window.history.state).toEqual({ idx: 1, scrollY: 900 });
    expect(window.scrollY).toBe(500);
  });

  it('opens a page at its top, and Back returns to where the last one was left', () => {
    const router = openApp('navigate', { idx: 0, scrollY: 0 });
    const first = router.current.route;
    window.scrollTo(0, 640);

    act(() => router.current.pushRoute({ kind: 'title', itemId: 'jf-1' }));
    expect(router.current.route).toMatchObject({ kind: 'title', itemId: 'jf-1' });
    expect(window.history.state).toEqual({ idx: 1, scrollY: 0, from: '/anime' });
    expect(window.scrollY).toBe(0);

    act(() => window.history.back());
    expect(window.location.pathname).toBe('/anime');
    expect(router.current.route).toEqual(first);
    expect(window.history.state).toEqual({ idx: 0, scrollY: 640 });
    expect(router.current.consumePendingScroll()).toBe(640);
  });

  it('saves nothing when the tab is hidden', () => {
    openApp('navigate', { idx: 0, scrollY: 0 });
    window.scrollTo(0, 480);
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(window.history.state).toEqual({ idx: 0, scrollY: 0 });
  });
});
