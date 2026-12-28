import { useCallback, useEffect, useRef, useState } from 'react';
import { downloadsApi } from '../api/downloadsApi';
import type { MediaItem, ReleaseSearchState, SeasonChoice } from '../types';

/** After this time, the results so far can be shown without waiting for the slow sites. */
const PATIENCE_SECONDS = 8;

const EMPTY: ReleaseSearchState = {
  releases: [],
  needsSubtitles: true,
  sites: [],
  finished: false,
};

/** Reads the episodes inside a release. */
export function fetchReleaseContents(
  item: MediaItem,
  season: number,
  releaseId: string,
  signal: AbortSignal
) {
  return downloadsApi.readContents(item, season, releaseId, signal);
}

/** Searches as long as it is shown. Another season starts over. Results come all at once, so nothing moves. */
export function useReleaseSearch(item: MediaItem, season: SeasonChoice, specials?: number[]) {
  // Most likely answer until the server knows the language, so that the filters stay in place
  const [state, setState] = useState(() => ({
    ...EMPTY,
    needsSubtitles: item.format.startsWith('anime'),
  }));
  const [error, setError] = useState<string | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [searchSeq, setSearchSeq] = useState(0);
  const running = useRef<AbortController | null>(null);
  const isSearching = !state.finished && !error;

  const { tmdbId, format, title, folder } = item;
  const specialKey = specials?.join(',');

  const search = useCallback(
    (fresh: boolean) => {
      running.current?.abort();
      const controller = new AbortController();
      running.current = controller;
      setState((shown) => ({ ...EMPTY, needsSubtitles: shown.needsSubtitles }));
      setError(null);
      setElapsedSeconds(0);
      setSearchSeq((n) => n + 1);
      downloadsApi
        .searchReleases({ tmdbId, format, title, poster: '', folder }, season, {
          fresh,
          specials: specialKey ? specialKey.split(',').map(Number) : undefined,
          signal: controller.signal,
          onUpdate: (update) => {
            if (!controller.signal.aborted) setState(update);
          },
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted) return;
          setError(err instanceof Error ? err.message : 'The search failed');
        });
    },
    [tmdbId, format, title, folder, season, specialKey]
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

  const showResultsNow = () => {
    running.current?.abort();
    setState((shown) => ({
      ...shown,
      sites: shown.sites.map((s) => (s.state === 'searching' ? { ...s, state: 'failed' } : s)),
      finished: true,
    }));
  };

  return {
    ...state,
    error,
    isSearching,
    elapsedSeconds,
    canShowNow: isSearching && elapsedSeconds >= PATIENCE_SECONDS && state.releases.length > 0,
    showResultsNow,
    searchAgain: () => search(true),
  };
}
