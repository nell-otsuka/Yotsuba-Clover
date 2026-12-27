import { useCallback, useEffect, useRef, useState } from 'react';
import { HistoryEntry, isRightBelow, readHistoryEntry } from '../utils/historyEntry';
import { AppRoute, formatRoute, parseRoute } from '../utils/routes';
import {
  afterWindows,
  closeWindowOnBack,
  isWindowEntry,
  noteAddress,
} from '../utils/windowHistory';

function readHistoryState(): HistoryEntry {
  return readHistoryEntry(window.history.state);
}

function safeReplaceState(state: HistoryEntry, url: string) {
  try {
    window.history.replaceState(state, '', url);
  } catch {
    // Ignore history rate-limit or restricted context errors (e.g., Safari SecurityError)
  }
}

function isBackForwardLoad(): boolean {
  const nav = window.performance?.getEntriesByType?.('navigation')?.[0] as
    | PerformanceNavigationTiming
    | undefined;
  return nav?.type === 'back_forward';
}

const currentUrl = () => `${window.location.pathname}${window.location.search}`;

export function useRouter() {
  const [route, setRoute] = useState<AppRoute>(
    () => parseRoute(window.location.pathname, window.location.search).route
  );
  const [{ canonical: isInitialCanonical, isUnknown: isInitialUnknown = false }] = useState(() =>
    parseRoute(window.location.pathname, window.location.search)
  );
  // Restore scroll only on back/forward navigation, never on a page refresh
  const pendingScrollYRef = useRef<number | null>(
    isBackForwardLoad() ? readHistoryState().scrollY || null : null
  );
  const historyIdxRef = useRef<number>(readHistoryState().idx);

  // Take over scroll restoration so Back from a title restores exact scroll position after render
  useEffect(() => {
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
    const existing = readHistoryState();
    historyIdxRef.current = existing.idx;
    const url = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (isBackForwardLoad()) {
      safeReplaceState(existing, url);
    } else {
      safeReplaceState({ ...existing, scrollY: 0 }, url);
      if (!window.location.hash) window.scrollTo(0, 0);
    }
  }, []);

  // Listen for browser Back and Forward
  useEffect(() => {
    const onPopState = () => {
      if (closeWindowOnBack(historyIdxRef.current)) return;
      const state = readHistoryState();
      historyIdxRef.current = state.idx;
      pendingScrollYRef.current = state.scrollY;
      const parsed = parseRoute(window.location.pathname, window.location.search);
      setRoute(parsed.route);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const pushRouteNow = useCallback((next: AppRoute, options?: { scrollTop?: boolean }) => {
    const targetUrl = formatRoute(next);
    const fromUrl = currentUrl();
    const shouldScrollTop = options?.scrollTop ?? true;

    if (targetUrl === fromUrl) {
      setRoute(next);
      if (shouldScrollTop) window.scrollTo(0, 0);
      return;
    }

    // Snapshot current page scroll position onto the outgoing history entry before pushing
    safeReplaceState(
      { ...readHistoryState(), scrollY: window.scrollY } satisfies HistoryEntry,
      fromUrl
    );

    const nextIdx = historyIdxRef.current + 1;
    historyIdxRef.current = nextIdx;
    window.history.pushState(
      { idx: nextIdx, scrollY: 0, from: fromUrl } satisfies HistoryEntry,
      '',
      targetUrl
    );
    pendingScrollYRef.current = null;
    setRoute(next);
    if (shouldScrollTop) window.scrollTo(0, 0);
  }, []);

  const pushRoute = useCallback(
    (next: AppRoute, options?: { scrollTop?: boolean }) =>
      afterWindows(() => pushRouteNow(next, options)),
    [pushRouteNow]
  );

  const replaceRoute = useCallback((next: AppRoute, options?: { scrollTop?: boolean }) => {
    const targetUrl = formatRoute(next);
    const shouldScrollTop = Boolean(options?.scrollTop);
    noteAddress(targetUrl);
    safeReplaceState(
      {
        ...readHistoryState(),
        ...(isWindowEntry() ? { isWindow: true } : {}),
        scrollY: shouldScrollTop ? 0 : window.scrollY,
      } satisfies HistoryEntry,
      targetUrl
    );
    setRoute(next);
    if (shouldScrollTop) window.scrollTo(0, 0);
  }, []);

  /** Opens a parent page, such as the title page from its player, without growing the history. */
  const goUpTo = useCallback(
    (parent: AppRoute) =>
      afterWindows(() => {
        if (isRightBelow(readHistoryState(), formatRoute(parent))) window.history.back();
        else replaceRoute(parent, { scrollTop: true });
      }),
    [replaceRoute]
  );

  const goBackOr = useCallback(
    (fallback: AppRoute) =>
      afterWindows(() => {
        if (historyIdxRef.current > 0 && window.history.length > 1) {
          window.history.back();
        } else {
          pushRoute(fallback);
        }
      }),
    [pushRoute]
  );

  const consumePendingScroll = useCallback((): number | null => {
    const y = pendingScrollYRef.current;
    pendingScrollYRef.current = null;
    return y;
  }, []);

  return {
    route,
    isInitialCanonical,
    isInitialUnknown,
    pushRoute,
    replaceRoute,
    goBackOr,
    goUpTo,
    consumePendingScroll,
  };
}
