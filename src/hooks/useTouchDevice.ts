import { useSyncExternalStore } from 'react';

const QUERY = '(pointer: coarse)';

/** Phones and tablets, the same rule as the `pointer-coarse:` styles. */
export function isTouchDevice(): boolean {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.(QUERY).matches);
}

function subscribe(onChange: () => void) {
  const media = window.matchMedia(QUERY);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

export function useTouchDevice(): boolean {
  return useSyncExternalStore(subscribe, isTouchDevice, () => false);
}
