import { RankedRelease, ReleaseProblem } from './releaseRanking.js';
import { SearchSite } from './releaseSearch.js';

const PROBLEM_TEXT: Partial<Record<ReleaseProblem, string>> = {
  quality: 'not 1080p',
  dubbed: 'only a dub',
  burnedIn: 'with other subtitles in the picture',
  tooBig: 'too big for the disk',
  fewSeeders: 'without enough seeders',
};

/** "12 releases were found, but none fits: 7 not 1080p, 5 too big for the disk." */
export function explainNothing({
  sites,
  releases,
  refusals,
}: {
  sites: SearchSite[];
  releases: RankedRelease[];
  refusals: string[];
}): string {
  const failed = sites.filter((s) => s.state === 'failed').map((s) => s.name);
  return joinSentences(
    refusals.length > 0 ? `${refusals[0]}.` : releases.length > 0 ? countProblems(releases) : 'No release was found.',
    failed.length > 0 && `${failed.join(' and ')} did not answer.`
  );
}

function countProblems(releases: RankedRelease[]): string {
  const counts = new Map<string, number>();
  for (const { problems } of releases) {
    const text = problems.map((p) => PROBLEM_TEXT[p]).find(Boolean);
    if (text) counts.set(text, (counts.get(text) ?? 0) + 1);
  }
  const list = [...counts].sort((a, b) => b[1] - a[1]).map(([text, count]) => `${count} ${text}`);
  const total = releases.length === 1 ? '1 release was' : `${releases.length} releases were`;
  return `${total} found, but none fits${list.length > 0 ? `: ${list.join(', ')}` : ''}.`;
}

export function listEpisodes(numbers: number[]): string {
  return `${numbers.length === 1 ? 'episode' : 'episodes'} ${numbers.join(', ')}`;
}

export function joinSentences(...sentences: (string | false | undefined)[]): string {
  return sentences.filter(Boolean).join(' ');
}
