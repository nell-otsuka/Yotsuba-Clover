import { useCallback, useState } from 'react';
import type { MediaItem } from '../types';

const STORAGE_KEY = 'yotsuba_release_order';
const MAX_KEPT = 300;

function load(): string[] {
  try {
    const kept: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(kept) ? kept.filter((key) => typeof key === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Whether the episodes of a title are shown and played in the order they came out, specials
 * included. The title page and the player share it, and this device keeps it for each title.
 */
export function useReleaseOrder(item: Pick<MediaItem, 'id' | 'entryId' | 'tmdbId'>) {
  // The id changes once a title is installed
  const key = item.tmdbId && !item.entryId ? `tv:${item.tmdbId}` : item.id;
  const [kept, setKept] = useState(load);

  const setInOrder = useCallback((inOrder: boolean) => {
    const others = load().filter((other) => other !== key);
    const next = inOrder ? [...others, key].slice(-MAX_KEPT) : others;
    setKept(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Private windows can refuse storage; the choice then lasts until reload
    }
  }, [key]);
  return [kept.includes(key), setInOrder] as const;
}
