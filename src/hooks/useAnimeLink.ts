import { useCallback, useEffect, useState } from 'react';
import type { AnimeLink } from '../api/animeApi';
import { animeApi } from '../api/animeApi';

export const searchLinkTitles = async (query: string) => (await animeApi.searchTitles(query)).titles;

export const describeLinkProblem = (err: unknown) =>
  err instanceof Error ? err.message : 'Yotsuba does not answer';

/** Which title on TMDB an AniList entry is, and how to change that. */
export function useAnimeLink(entryId: number, onSaved: () => void) {
  const [link, setLink] = useState<AnimeLink | null>(null);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    let isOpen = true;
    animeApi
      .getLink(entryId)
      .then((res) => isOpen && setLink(res.link))
      .catch((err) => isOpen && setProblem(describeLinkProblem(err)));
    return () => {
      isOpen = false;
    };
  }, [entryId]);

  const save = useCallback(
    async (key: string | null) => {
      setProblem('');
      try {
        await animeApi.setLink(entryId, key);
        onSaved();
      } catch (err) {
        setProblem(describeLinkProblem(err));
      }
    },
    [entryId, onSaved]
  );

  return { isByHand: link?.source === 'admin', problem, save };
}
