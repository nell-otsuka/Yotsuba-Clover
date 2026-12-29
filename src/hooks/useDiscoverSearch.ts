import { useEffect, useState } from 'react';
import { discoverApi } from '../api/arrApi';
import type { DiscoverBrowseParams } from '../api/arrApi';
import type { MediaItem } from '../types';

/** After the last letter. Every search counts for the limit of AniList. */
export const SEARCH_DELAY_MS = 500;
const IS_CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

/** Two letters say as much in Japanese, Chinese and Korean as three elsewhere. */
export function isLongEnough(query: string): boolean {
  const letters = [...query.trim()];
  return letters.length >= (letters.some((letter) => IS_CJK.test(letter)) ? 2 : 3);
}

/** Fetches a page of Discover titles matching the given browse parameters. */
export function browseDiscover(params: DiscoverBrowseParams) {
  return discoverApi.browse(params);
}

/** What to search for, once someone stopped typing or pressed Enter. */
export function useSearchTerm(query: string) {
  const q = query.trim();
  const [term, setTerm] = useState('');
  useEffect(() => {
    if (!isLongEnough(q)) {
      setTerm('');
      return;
    }
    const timer = window.setTimeout(() => setTerm(q), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [q]);
  return {
    term: term === q ? term : '',
    isWaiting: term !== q && isLongEnough(q),
    searchNow: () => setTerm(q),
  };
}

export interface DiscoverSearch {
  items: MediaItem[];
  loading: boolean;
  failed: boolean;
}

/** Everything one part of Discover knows with this name. */
export function useDiscoverSearch(
  { term, isWaiting }: Pick<ReturnType<typeof useSearchTerm>, 'term' | 'isWaiting'>,
  tab: DiscoverBrowseParams['tab'],
  enabled: boolean
): DiscoverSearch {
  const active = enabled && term !== '';
  const [result, setResult] = useState({ term: '', items: [] as MediaItem[], failed: false });

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    browseDiscover({ tab, query: term })
      .then((res) => {
        if (!cancelled) setResult({ term, items: res.items, failed: false });
      })
      .catch(() => {
        if (!cancelled) setResult({ term, items: [], failed: true });
      });
    return () => {
      cancelled = true;
      // The same words are asked again after an error
      setResult((prev) => (prev.failed ? { ...prev, term: '' } : prev));
    };
  }, [term, tab, active]);

  const ready = active && result.term === term;
  return {
    items: ready ? result.items : [],
    loading: enabled && (isWaiting || (active && !ready)),
    failed: ready && result.failed,
  };
}
