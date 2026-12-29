import { useEffect, useState } from 'react';
import type { AnimeReport } from '../api/animeApi';
import { animeApi } from '../api/animeApi';

/** How the anime of the library divides into cards, read every time it is asked for. */
export function useAnimeReport(isAsked: boolean) {
  const [report, setReport] = useState<AnimeReport | null>(null);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    if (!isAsked) return;
    let isOpen = true;
    setReport(null);
    setProblem('');
    animeApi
      .getReport()
      .then((found) => isOpen && setReport(found))
      .catch(
        (err) => isOpen && setProblem(err instanceof Error ? err.message : 'Yotsuba does not answer')
      );
    return () => {
      isOpen = false;
    };
  }, [isAsked]);

  return { report, problem };
}
