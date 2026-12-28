import { useCallback, useState } from 'react';
import { settingsApi } from '../api/settingsApi';
import type { CollectionChoices } from '../api/settingsApi';
import { errorText } from '../utils/apiError';

/** The Jellyfin collections and download folders a page can use. Null until `load` got them. */
export function useCollectionSources() {
  const [sources, setSources] = useState<CollectionChoices | null>(null);
  const load = useCallback(() => {
    void settingsApi
      .getCollectionChoices()
      .then(setSources)
      .catch(() => {
        // They are optional, and the next load tries again
      });
  }, []);
  return { sources, load };
}

/** Gets the titles of a collection made in Jellyfin. */
export function useBoxSetCopy(onCopied: (id: string, titles: string[]) => void) {
  const [copyError, setCopyError] = useState('');
  const copy = async (id: string) => {
    setCopyError('');
    try {
      onCopied(id, (await settingsApi.getBoxSetTitles(id)).titles);
    } catch (err) {
      setCopyError(errorText(err, 'Could not copy it'));
    }
  };
  return { copyError, copy };
}
