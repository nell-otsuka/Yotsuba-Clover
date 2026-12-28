import { useEffect, useState } from 'react';
import { libraryApi } from '../api/libraryApi';
import type { RelatedTitle } from '../types';

/** Shown at once when a title is opened again. */
const relatedCache = new Map<string, RelatedTitle[]>();

/** Loads related titles for a media item, reusing cached results immediately. */
export function useRelatedTitles(mediaType: 'movie' | 'tv', tmdbId: number) {
  const id = `${mediaType}:${tmdbId}`;
  const [related, setRelated] = useState(relatedCache.get(id));

  useEffect(() => {
    let isCurrent = true;
    void libraryApi
      .getRelated(mediaType, tmdbId)
      .then((res) => {
        relatedCache.set(id, res.titles);
        return res.titles;
      })
      .catch(() => relatedCache.get(id) ?? [])
      .then((titles) => {
        if (isCurrent) setRelated(titles);
      });
    return () => {
      isCurrent = false;
    };
  }, [id, mediaType, tmdbId]);

  return related;
}
