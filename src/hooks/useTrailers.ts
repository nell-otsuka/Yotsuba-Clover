import { useEffect, useState } from 'react';
import { libraryApi } from '../api/libraryApi';
import type { Trailer } from '../types';

/** Shown at once when a title is opened again. */
const known = new Map<string, Trailer[]>();

/** The trailers of a title, undefined until they are known. */
export function useTrailers(mediaType: 'movie' | 'tv', tmdbId: number): Trailer[] | undefined {
  const id = `${mediaType}:${tmdbId}`;
  const [loaded, setLoaded] = useState<{ id: string; list: Trailer[] } | null>(null);

  useEffect(() => {
    if (!tmdbId) return;
    let isCurrent = true;
    void libraryApi
      .getTrailers(mediaType, tmdbId)
      .then((res) => {
        known.set(id, res.trailers);
        return res.trailers;
      })
      .catch(() => known.get(id) ?? [])
      .then((list) => isCurrent && setLoaded({ id, list }));
    return () => {
      isCurrent = false;
    };
  }, [id, mediaType, tmdbId]);

  if (!tmdbId) return [];
  return loaded?.id === id ? loaded.list : known.get(id);
}
