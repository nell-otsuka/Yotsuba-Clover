import { useEffect, useState } from 'react';
import { libraryApi } from '../api/libraryApi';
import type { MediaItem, RelatedTitle } from '../types';
import { cardKeyOf } from '../utils/animeCards';
import { mediaTypeOf } from '../utils/format';

/** Shown at once when a title is opened again. */
const relatedCache = new Map<string, RelatedTitle[]>();

/** Loads related titles for a media item, reusing cached results immediately. */
export function useRelatedTitles(item: Pick<MediaItem, 'entryId' | 'format' | 'tmdbId'>) {
  const { entryId, tmdbId } = item;
  const mediaType = mediaTypeOf(item.format);
  const id = cardKeyOf(item);
  const [related, setRelated] = useState(relatedCache.get(id));

  useEffect(() => {
    let isCurrent = true;
    void (entryId ? libraryApi.getRecommended(entryId) : libraryApi.getRelated(mediaType, tmdbId))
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
  }, [id, entryId, mediaType, tmdbId]);

  return related;
}
