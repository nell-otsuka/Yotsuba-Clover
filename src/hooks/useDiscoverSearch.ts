import { useEffect, useState } from 'react';
import { discoverApi } from '../api/arrApi';
import type { MediaItem } from '../types';

const DEBOUNCE_MS = 250;
const MIN_LENGTH = 2;

/** Searches every title that Discover knows while someone types. */
export function useDiscoverSearch(query: string, enabled: boolean) {
  const q = query.trim();
  const active = enabled && q.length >= MIN_LENGTH;
  const [result, setResult] = useState<{ q: string; items: MediaItem[]; failed: boolean }>({
    q: '',
    items: [],
    failed: false,
  });

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      discoverApi
        .browse({ tab: 'all', query: q })
        .then((res) => {
          if (!cancelled) setResult({ q, items: res.items, failed: false });
        })
        .catch(() => {
          if (!cancelled) setResult({ q, items: [], failed: true });
        });
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [q, active]);

  const ready = active && result.q === q;
  return {
    items: ready ? result.items : [],
    loading: active && !ready,
    failed: ready && result.failed,
  };
}
