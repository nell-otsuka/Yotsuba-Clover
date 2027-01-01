import type { JoinedSeasons, Release, ReleaseProblem, SeasonChoice } from '../types';
import { describeEpisodes, formatGB, formatSeasons } from './downloads';
import { describeQuality, holdsEpisode, ReleaseFilters } from './releases';

/** Space that has to stay free after a download, as on the server. */
const DISK_RESERVE_GB = 2;

/** With one of these, a release is never the Best choice. */
const BLOCKING: ReleaseProblem[] = ['quality', 'dubbed', 'burnedIn', 'fewSeeders'];

export interface ReleasePick {
  release: Release;
  /** Null for everything of the season in it, and for movies. */
  episodes: number[] | null;
}

/** What one tap downloads: a release, or several that have the wanted episodes together. */
export interface ReleaseChoice {
  id: string;
  /** Best first. */
  picks: ReleasePick[];
  /** Wanted episodes that none of them has. */
  missing: number[];
  needsGB: number;
  /** Only a part of a release is downloaded, and nobody knows how big it is exactly. */
  isEstimate: boolean;
  seeders: number;
  problems: ReleaseProblem[];
  /** Space for it, with what it replaces gone. Null when nobody knows. */
  roomGB: number | null;
  isTooBig: boolean;
}

interface ChoiceContext {
  season: SeasonChoice;
  /** Null for movies, all seasons, and when nobody knows the episodes. */
  wanted: number[] | null;
  /** Wanted is all there is of the season, so whole releases do not have to be told apart. */
  isEverything: boolean;
  freeGB: number | null;
  /** What goes when these episodes are downloaded again. */
  measureOld?: (episodes: number[] | null) => number;
}

/** About how much some episodes of a release need. */
export function estimateGB({ sizeGB, videoCount }: Release, episodes: number[] | null): number {
  return episodes ? sizeGB * Math.min(1, episodes.length / Math.max(1, videoCount)) : sizeGB;
}

function isPartOf({ videoCount }: Release, episodes: number[] | null): boolean {
  return episodes !== null && episodes.length < videoCount;
}

export function isTooBig(needsGB: number, freeGB: number | null): boolean {
  return freeGB !== null && needsGB + DISK_RESERVE_GB > freeGB;
}

/** Releases come best first. What misses the fewest episodes comes first here. */
export function listChoices(releases: Release[], context: ChoiceContext): ReleaseChoice[] {
  const { season, wanted, isEverything, freeGB, measureOld } = context;
  const rank = new Map(releases.map((r, i) => [r.id, i]));
  const byRank = (a: ReleasePick, b: ReleasePick) =>
    rank.get(a.release.id)! - rank.get(b.release.id)!;
  const describe = (picks: ReleasePick[]): ReleaseChoice => {
    const held = picks.flatMap((p) => p.episodes ?? wanted ?? []);
    const needsGB = picks.reduce((sum, p) => sum + estimateGB(p.release, p.episodes), 0);
    const sorted = [...picks].sort(byRank);
    const chosen = picks.some((p) => !p.episodes) ? null : held;
    const roomGB = freeGB === null ? null : freeGB + (measureOld?.(chosen) ?? 0);
    return {
      id: sorted[0].release.id,
      picks: sorted,
      missing: wanted?.filter((n) => !held.includes(n)) ?? [],
      needsGB,
      isEstimate: picks.some((p) => isPartOf(p.release, p.episodes)),
      seeders: Math.min(...picks.map((p) => p.release.seeders)),
      problems: [...new Set(sorted.flatMap((p) => p.release.problems))],
      roomGB,
      isTooBig: isTooBig(needsGB, roomGB),
    };
  };
  if (!wanted) return releases.map((release) => describe([{ release, episodes: null }]));

  const heldBy = (release: Release) => wanted.filter((n) => holdsEpisode(release, n));
  const isWhole = (release: Release) => heldBy(release).length === wanted.length;
  const whole = releases
    .filter(isWhole)
    .map((release) =>
      describe([
        { release, episodes: isEverything && season !== 0 && !release.episodes ? null : wanted },
      ])
    );
  const parts = releases.filter((r) => !isWhole(r) && heldBy(r).length > 0);
  const kinds = new Map<string, Release[]>();
  for (const release of parts) {
    const kind = kindOf(release);
    kinds.set(kind, [...(kinds.get(kind) ?? []), release]);
  }
  const together = [...kinds.values()].map((kind) => {
    const own = collect(kind, wanted);
    const left = wanted.filter((n) => !own.some((p) => p.episodes?.includes(n)));
    // A few gaps are filled with others that are as good
    const others =
      left.length > 0 && left.length <= wanted.length / 2
        ? collect(
            parts.filter((r) => !kind.includes(r) && isAsGood(r, kind[0])),
            left
          )
        : [];
    return describe([...own, ...others]);
  });
  // A special with an uncertain name may be anything
  const doubt = (choice: ReleaseChoice) =>
    season === 0 && choice.problems.includes('unconfirmed') ? 1 : 0;
  return [...whole, ...together].sort(
    (a, b) =>
      doubt(a) - doubt(b) || a.missing.length - b.missing.length || byRank(a.picks[0], b.picks[0])
  );
}

/** Releases of the same group are made the same way. */
function kindOf({ id, group, resolution, audio }: Release): string {
  return group ? [group.toLowerCase(), resolution, audio].join('|') : id;
}

function isAsGood(release: Release, than: Release): boolean {
  return (
    release.resolution === than.resolution &&
    release.problems.every((problem) => than.problems.includes(problem))
  );
}

/** As few releases as possible that have the wanted episodes together. */
function collect(releases: Release[], wanted: number[]): ReleasePick[] {
  const left = new Set(wanted);
  const picks: ReleasePick[] = [];
  const heldBy = (release: Release) => [...left].filter((n) => holdsEpisode(release, n));
  const open = [...releases];
  while (left.size > 0) {
    let best = -1;
    let episodes: number[] = [];
    open.forEach((release, i) => {
      const held = heldBy(release);
      if (held.length > episodes.length) [best, episodes] = [i, held];
    });
    if (best < 0) break;
    const [release] = open.splice(best, 1);
    picks.push({ release, episodes });
    episodes.forEach((n) => left.delete(n));
  }
  return picks;
}

const listBlocking = ({ problems }: ReleaseChoice) => problems.filter((p) => BLOCKING.includes(p));
const canRecommend = (choice: ReleaseChoice) => listBlocking(choice).length === 0;

export function findBestChoice(choices: ReleaseChoice[]): ReleaseChoice | undefined {
  return choices.find((c) => canRecommend(c) && !c.isTooBig);
}

/** "A better release needs 4.0 GB, 3.0 GB is free." when only the disk keeps out a better one. */
export function describeMissingSpace(
  choices: ReleaseChoice[],
  best: ReleaseChoice | undefined
): string | null {
  const better = choices.find((c) => c === best || (c.isTooBig && canRecommend(c)));
  if (!better || better === best || better.roomGB === null) return null;
  return `A better release needs ${formatGB(better.needsGB)}, ${formatGB(better.roomGB)} is free.`;
}

/** Why none of them is the Best choice, when it is not the disk. */
export function explainNoBest(choices: ReleaseChoice[]): string {
  const isOnlyBurnedIn = (choice: ReleaseChoice) => listBlocking(choice).join() === 'burnedIn';
  if (choices.some(isOnlyBurnedIn)) return 'All good releases have subtitles in the picture.';
  // The server says which releases do not have the chosen quality, so any other one shows it
  const chosen = choices.flatMap((c) => c.picks).find((p) => !p.release.problems.includes('quality'));
  const quality = chosen ? describeQuality(chosen.release) : 'the quality from Settings';
  return `No release has ${quality}, original audio and enough seeders.`;
}

export function filterChoices(choices: ReleaseChoice[], filters: ReleaseFilters): ReleaseChoice[] {
  const isShown = ({ release }: ReleasePick) =>
    (filters.quality === 'all' || release.resolution === Number(filters.quality)) &&
    (filters.subtitles === 'all' || release.subtitles === 'wanted');
  return choices
    .filter((c) => c.picks.every(isShown))
    .sort(
      (a, b) =>
        a.missing.length - b.missing.length ||
        (filters.sort === 'size' ? 0 : b.seeders - a.seeders) ||
        a.needsGB - b.needsGB
    );
}

/** The episodes a choice downloads, or null when that is all of the season. */
export function listChosen({ picks }: ReleaseChoice): number[] | null {
  return picks.some((p) => !p.episodes)
    ? null
    : picks.flatMap((p) => p.episodes ?? []).sort((a, b) => a - b);
}

/** "Episodes 1-8" or "Whole Season". Empty for movies and for a single special. */
export function describeChoice(
  choice: ReleaseChoice,
  season: SeasonChoice,
  joined?: JoinedSeasons
): string {
  if (season === null) return '';
  if (season === 'all') return formatSeasons(choice.picks[0].release.seasons);
  const episodes = listChosen(choice);
  if (!episodes) return 'Whole Season';
  // The menu above says already which special it is
  if (season === 0 && !joined?.[0] && episodes.length === 1 && choice.missing.length === 0) return '';
  return describeEpisodes(episodes, season, joined);
}

/** "~37 GB" for a part of a bigger release */
export function formatNeededSize({ needsGB, isEstimate }: ReleaseChoice): string {
  return `${isEstimate ? '~' : ''}${formatGB(needsGB)}`;
}
