import { useCallback, useEffect, useRef, useState } from 'react';
import { settingsApi } from '../api/settingsApi';
import type { FolderListing } from '../api/settingsApi';
import { errorText } from '../utils/apiError';

/** The folders Jellyfin can see. Begins at `start`, or at the drives if that is not there. */
export function useFolderListing(start: string) {
  const [listing, setListing] = useState<FolderListing | null>(null);
  const [error, setError] = useState('');
  const requestRef = useRef(0);

  const open = useCallback(async (path: string, fallback?: string) => {
    const request = ++requestRef.current;
    setError('');
    try {
      const next = await settingsApi
        .getFolders(path)
        .catch((err) =>
          fallback === undefined ? Promise.reject(err) : settingsApi.getFolders(fallback)
        );
      if (request === requestRef.current) setListing(next);
    } catch (err) {
      if (request === requestRef.current) setError(errorText(err, 'Jellyfin does not answer'));
    }
  }, []);

  useEffect(() => {
    void open(start, '');
    return () => {
      requestRef.current += 1;
    };
  }, [open, start]);

  return { listing, error, open: (path: string) => void open(path) };
}
