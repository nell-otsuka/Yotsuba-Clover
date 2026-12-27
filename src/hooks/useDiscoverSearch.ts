import { useEffect, useState } from 'react';
import { discoverApi } from '../api/arrApi';
import type { DiscoverBrowseParams } from '../api/arrApi';
import type { MediaItem } from '../types';

const DEBOUNCE_MS = 250;
const MIN_LENGTH = 2;

/** Fetches a page of Discover titles matching the given browse parameters. */
export function browseDiscover(params: DiscoverBrowseParams) {
  return discoverApi.browse(params);
}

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
      browseDiscover({ tab: 'all', query: q })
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
