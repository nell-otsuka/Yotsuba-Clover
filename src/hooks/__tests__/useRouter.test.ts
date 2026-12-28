import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const hookState = vi.hoisted(() => ({
  slots: [] as unknown[],
  index: 0,
  effects: [] as Array<() => void | (() => void)>,
  reset() {
    this.slots = [];
    this.effects = [];
    this.index = 0;
  },
  flushEffects() {
    const queue = this.effects.splice(0, this.effects.length);
    for (const fn of queue) fn();
  },
}));

vi.mock('react', async () => {
  const actual = await vi.importActual<typeof import('react')>('react');
  return {
    ...actual,
    useState: (init: unknown) => {
      const idx = hookState.index++;
      if (!(idx in hookState.slots)) {
        hookState.slots[idx] = typeof init === 'function' ? (init as () => unknown)() : init;
      }
      const setState = (next: unknown) => {
        hookState.slots[idx] =
          typeof next === 'function'
            ? (next as (prev: unknown) => unknown)(hookState.slots[idx])
            : next;
      };
      return [hookState.slots[idx], setState];
    },
    useRef: (init: unknown) => {
      const idx = hookState.index++;
      if (!(idx in hookState.slots)) {
        hookState.slots[idx] = { current: init };
      }
      return hookState.slots[idx];
    },
    useCallback: <T>(fn: T) => fn,
    useEffect: (fn: () => void | (() => void)) => {
      hookState.effects.push(fn);
    },
  };
});

import { useRouter } from '../useRouter';

interface Entry {
  state: unknown;
  url: string;
}

function stubBrowser(navType: NavigationTimingType, initialState: unknown, initialUrl = '/anime') {
  const entries: Entry[] = [{ state: initialState, url: initialUrl }];
  let at = 0;
  const windowListeners = new Map<string, Array<() => void>>();
  const documentListeners = new Map<string, Array<() => void>>();
  const scrollTo = vi.fn();
  const fakeWindow = {
    scrollY: 0,
    scrollTo,
    location: {
      pathname: initialUrl.split('?')[0],
      search: initialUrl.includes('?') ? `?${initialUrl.split('?')[1]}` : '',
      hash: '',
    },
    performance: {
      getEntriesByType: (entryType: string) =>
        entryType === 'navigation' ? [{ type: navType }] : [],
    },
    history: {
      scrollRestoration: 'auto' as ScrollRestoration,
      get length() {
        return entries.length;
      },
      get state() {
        return entries[at].state;
      },
      replaceState: (state: unknown, _title: string, url?: string) => {
        entries[at] = { state, url: url ?? entries[at].url };
        const [pathname, rest = ''] = entries[at].url.split('?');
        fakeWindow.location.pathname = pathname;
        fakeWindow.location.search = rest ? `?${rest}` : '';
      },
      pushState: (state: unknown, _title: string, url?: string) => {
        entries.splice(++at, entries.length, { state, url: url ?? entries[at].url });
        const [pathname, rest = ''] = entries[at].url.split('?');
        fakeWindow.location.pathname = pathname;
        fakeWindow.location.search = rest ? `?${rest}` : '';
      },
      back: () => {
        if (at <= 0) return;
        at -= 1;
        const [pathname, rest = ''] = entries[at].url.split('?');
        fakeWindow.location.pathname = pathname;
        fakeWindow.location.search = rest ? `?${rest}` : '';
        for (const cb of windowListeners.get('popstate') ?? []) cb();
      },
    },
    addEventListener: (name: string, cb: () => void) => {
      windowListeners.set(name, [...(windowListeners.get(name) ?? []), cb]);
    },
    removeEventListener: (name: string, cb: () => void) => {
      windowListeners.set(
        name,
        (windowListeners.get(name) ?? []).filter((fn) => fn !== cb)
      );
    },
  };
  const fakeDocument = {
    hidden: false,
    addEventListener: (name: string, cb: () => void) => {
      documentListeners.set(name, [...(documentListeners.get(name) ?? []), cb]);
    },
    removeEventListener: (name: string, cb: () => void) => {
      documentListeners.set(
        name,
        (documentListeners.get(name) ?? []).filter((fn) => fn !== cb)
      );
    },
  };
  vi.stubGlobal('window', fakeWindow);
  vi.stubGlobal('document', fakeDocument);
  return {
    fakeWindow,
    fakeDocument,
    scrollTo,
    entries,
    documentListeners,
    now: () => entries[at],
    fireVisibilityChange: () => {
      for (const cb of documentListeners.get('visibilitychange') ?? []) cb();
    },
  };
}

function mountRouter() {
  hookState.reset();
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const router = useRouter();
  hookState.flushEffects();
  return router;
}

describe('useRouter scroll restoration', () => {
  beforeEach(() => {
    hookState.reset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each<NavigationTimingType>(['navigate', 'reload'])(
    'ignores and resets saved scrollY on %s load',
    (navType) => {
      const browser = stubBrowser(navType, { idx: 1, scrollY: 900 });
      const router = mountRouter();

      expect(browser.fakeWindow.history.scrollRestoration).toBe('manual');
      expect(router.consumePendingScroll()).toBeNull();
      expect(browser.now().state).toEqual({ idx: 1, scrollY: 0 });
      expect(browser.scrollTo).toHaveBeenCalledWith(0, 0);
    }
  );

  it('tells only once that the first address was unknown', () => {
    stubBrowser('navigate', null, '/no-such-page/at/all');
    const router = mountRouter();
    expect(router.consumeFirstAddress()).toEqual({ isCanonical: false, isUnknown: true });
    expect(router.consumeFirstAddress()).toEqual({ isCanonical: true, isUnknown: false });
  });

  it('restores saved scrollY on back_forward load once', () => {
    const browser = stubBrowser('back_forward', { idx: 1, scrollY: 900 });
    const router = mountRouter();

    expect(router.consumePendingScroll()).toBe(900);
    expect(router.consumePendingScroll()).toBeNull();
    expect(browser.now().state).toEqual({ idx: 1, scrollY: 900 });
    expect(browser.scrollTo).not.toHaveBeenCalled();
  });

  it('snapshots scrollY on pushRoute and restores it on popstate back', () => {
    const browser = stubBrowser('navigate', { idx: 0, scrollY: 0 });
    const router = mountRouter();

    browser.fakeWindow.scrollY = 640;
    router.pushRoute({ kind: 'title', itemId: 'jf-1' });
    expect(browser.entries[0].state).toEqual({ idx: 0, scrollY: 640 });
    expect(browser.now().state).toEqual({ idx: 1, scrollY: 0, from: '/anime' });

    browser.fakeWindow.history.back();
    expect(router.consumePendingScroll()).toBe(640);
  });

  it('does not attach visibilitychange or write scrollY when hiding the tab', () => {
    const browser = stubBrowser('navigate', { idx: 0, scrollY: 0 });
    mountRouter();

    expect(browser.documentListeners.get('visibilitychange') ?? []).toHaveLength(0);
    browser.fakeWindow.scrollY = 480;
    browser.fakeDocument.hidden = true;
    browser.fireVisibilityChange();
    expect(browser.now().state).toEqual({ idx: 0, scrollY: 0 });
  });
});
