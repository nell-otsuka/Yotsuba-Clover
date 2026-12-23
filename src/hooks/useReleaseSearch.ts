import { useCallback, useEffect, useRef, useState } from 'react';
import { downloadsApi } from '../api/downloadsApi';
import { MediaItem, ReleaseSearchState } from '../types';
import { keepOrder } from '../utils/releases';

const EMPTY: ReleaseSearchState = {
  releases: [],
  choiceIds: [],
  needSpaceIds: [],
  needsSubtitles: true,
  sites: [],
  finished: false,
};

/** Searches as long as it is shown. Another season starts over. */
export function useReleaseSearch(item: MediaItem, season: number | null) {
  const [state, setState] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [searchSeq, setSearchSeq] = useState(0);
  const running = useRef<AbortController | null>(null);
  const isSearching = !state.finished && !error;

  const { tmdbId, format, title } = item;

  const search = useCallback(
    (fresh: boolean) => {
      running.current?.abort();
      const controller = new AbortController();
      running.current = controller;
      setState(EMPTY);
      setError(null);
      setElapsedSeconds(0);
      setSearchSeq((n) => n + 1);
      downloadsApi
        .searchReleases({ tmdbId, format, title, poster: '' }, season, {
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
    [tmdbId, format, title, season]
  );

  useEffect(() => {
    search(false);
    return () => running.current?.abort();
  }, [search]);

  useEffect(() => {
    if (!isSearching) return;
    const timer = setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [isSearching, searchSeq]);

  return {
    ...state,
    error,
    isSearching,
    elapsedSeconds,
    searchAgain: () => search(true),
  };
}
