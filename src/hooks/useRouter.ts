import { useCallback, useEffect, useRef, useState } from 'react';
import { AppRoute, formatRoute, parseRoute } from '../utils/routes';

interface HistoryEntryState {
  idx: number;
  scrollY: number;
}

function readHistoryState(): HistoryEntryState {
  const raw = window.history.state as Partial<HistoryEntryState> | null;
  return {
    idx: typeof raw?.idx === 'number' && Number.isFinite(raw.idx) ? raw.idx : 0,
    scrollY: typeof raw?.scrollY === 'number' && Number.isFinite(raw.scrollY) ? raw.scrollY : 0,
  };
}

export function useRouter() {
  const [route, setRoute] = useState<AppRoute>(
    () => parseRoute(window.location.pathname, window.location.search).route
  );
  const [isInitialCanonical] = useState<boolean>(
    () => parseRoute(window.location.pathname, window.location.search).canonical
  );
  const pendingScrollYRef = useRef<number | null>(null);
  const historyIdxRef = useRef<number>(readHistoryState().idx);

  // Take over scroll restoration so Back from a title restores exact scroll position after render
  useEffect(() => {
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
    const existing = readHistoryState();
    historyIdxRef.current = existing.idx;
    window.history.replaceState(
      existing,
      '',
      `${window.location.pathname}${window.location.search}`
    );
  }, []);

  // Listen for browser Back and Forward
  useEffect(() => {
    const onPopState = () => {
      const state = readHistoryState();
      historyIdxRef.current = state.idx;
      pendingScrollYRef.current = state.scrollY;
      const parsed = parseRoute(window.location.pathname, window.location.search);
      setRoute(parsed.route);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const pushRoute = useCallback((next: AppRoute, options?: { scrollTop?: boolean }) => {
    const targetUrl = formatRoute(next);
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    const shouldScrollTop = options?.scrollTop ?? true;

    if (targetUrl === currentUrl) {
      setRoute(next);
      if (shouldScrollTop) window.scrollTo(0, 0);
      return;
    }

    // Snapshot current page scroll position onto the outgoing history entry before pushing
    window.history.replaceState(
      { idx: historyIdxRef.current, scrollY: window.scrollY } satisfies HistoryEntryState,
      '',
      currentUrl
    );

    const nextIdx = historyIdxRef.current + 1;
    historyIdxRef.current = nextIdx;
    window.history.pushState(
      { idx: nextIdx, scrollY: 0 } satisfies HistoryEntryState,
      '',
      targetUrl
    );
    pendingScrollYRef.current = null;
    setRoute(next);
    if (shouldScrollTop) window.scrollTo(0, 0);
  }, []);

  const replaceRoute = useCallback((next: AppRoute, options?: { scrollTop?: boolean }) => {
    const targetUrl = formatRoute(next);
    window.history.replaceState(
      { idx: historyIdxRef.current, scrollY: window.scrollY } satisfies HistoryEntryState,
      '',
      targetUrl
    );
    setRoute(next);
    if (options?.scrollTop) window.scrollTo(0, 0);
  }, []);

  const goBackOr = useCallback(
    (fallback: AppRoute) => {
      if (historyIdxRef.current > 0) {
        window.history.back();
      } else {
        pushRoute(fallback);
      }
    },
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
    pushRoute,
    replaceRoute,
    goBackOr,
    consumePendingScroll,
  };
}
