import { useCallback, useSyncExternalStore } from 'react';

/** Phones and tablets, the same rule as the `pointer-coarse:` styles. */
const TOUCH = '(pointer: coarse)';
/** Too narrow for two columns, the same rule as the `max-lg:` styles. */
const ONE_COLUMN = '(width < 64rem)';
const PORTRAIT = '(orientation: portrait)';

function matches(query: string): boolean {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.(query).matches);
}

function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const media = window.matchMedia(query);
      media.addEventListener('change', onChange);
      return () => media.removeEventListener('change', onChange);
    },
    [query]
  );
  return useSyncExternalStore(
    subscribe,
    () => matches(query),
    () => false
  );
}

export const isTouchDevice = () => matches(TOUCH);
export const useTouchDevice = () => useMediaQuery(TOUCH);
export const useOneColumn = () => useMediaQuery(ONE_COLUMN);
export const usePortrait = () => useMediaQuery(PORTRAIT);
