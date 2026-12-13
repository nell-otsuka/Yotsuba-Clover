import { useCallback, useEffect, useState } from 'react';
import { anilistApi, SavedAniListMatch } from '../api/anilistApi';
import { NotifyFn } from './useToasts';

/** The AniList entry the user picked or accepted for each title, for Settings. */
export function useAniListMatches(notify: NotifyFn) {
  const [matches, setMatches] = useState<[string, SavedAniListMatch][]>([]);

  useEffect(() => {
    let cancelled = false;
    void anilistApi
      .getMatches()
      .then(({ matches: saved }) => {
        if (cancelled) return;
        setMatches(
          Object.entries(saved).sort(
            (a, b) => a[1].localTitle.localeCompare(b[1].localTitle) || a[1].season - b[1].season
          )
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const remove = useCallback(
    async (key: string) => {
      try {
        await anilistApi.removeMatch(key);
        setMatches((prev) => prev.filter(([k]) => k !== key));
      } catch (err) {
        notify(
          'Could Not Remove Match',
          err instanceof Error ? err.message : 'Server error',
          'warning'
        );
      }
    },
    [notify]
  );

  return { matches, remove: (key: string) => void remove(key) };
}
