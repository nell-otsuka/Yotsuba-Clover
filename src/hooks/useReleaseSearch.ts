import { useCallback, useEffect, useRef, useState } from 'react';
import { downloadsApi } from '../api/downloadsApi';
import { MediaItem, ReleaseSearchState } from '../types';
import { keepOrder } from '../utils/releases';

const EMPTY: ReleaseSearchState = {
  releases: [],
  recommendedId: null,
  skipped: null,
  needsSubtitles: true,
  sites: [],
  finished: false,
};

/** Searches as long as it is shown. Another season starts over. */
export function useReleaseSearch(item: MediaItem, season: number | null) {
  const [state, setState] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const running = useRef<AbortController | null>(null);
  const isSearching = !state.finished && !error;

  const search = useCallback(
    (fresh: boolean) => {
      running.current?.abort();
      const controller = new AbortController();
      running.current = controller;
      setState(EMPTY);
      setError(null);
      setElapsedSeconds(0);
      downloadsApi
        .searchReleases(item, season, {
          fresh,
          signal: controller.signal,
          onUpdate: (update) => {
            if (controller.signal.aborted) return;
            setState((shown) =>
              update.finished
                ? update
                : { ...update, releases: keepOrder(shown.releases.map((r) => r.id), update.releases) }
            );
          },
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted) return;
          setError(err instanceof Error ? err.message : 'The search failed');
        });
    },
    [item, season]
  );

  useEffect(() => {
    search(false);
    return () => running.current?.abort();
  }, [search]);

  useEffect(() => {
    if (!isSearching) return;
    const timer = setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [isSearching]);

  return {
    ...state,
    error,
    isSearching,
    elapsedSeconds,
    searchAgain: () => search(true),
  };
}
