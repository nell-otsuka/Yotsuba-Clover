import { MediaItem, Release, ReleaseProblem, SeasonChoice } from '../types';
import { formatGB, isInSeason } from './downloads';

export type QualityFilter = 'all' | '2160' | '1080' | '720';
export type SubtitleFilter = 'all' | 'wanted';
export type ReleaseSort = 'seeders' | 'size';

export interface ReleaseFilters {
  quality: QualityFilter;
  subtitles: SubtitleFilter;
  sort: ReleaseSort;
}

export const NO_FILTERS: ReleaseFilters = {
  quality: 'all',
  subtitles: 'all',
  sort: 'seeders',
};

const PROBLEM_LABELS: Partial<Record<ReleaseProblem, string>> = {
  dubbed: 'Dub only',
  burnedIn: 'Subtitles in the picture',
  fewSeeders: 'Few seeders',
};

export function holdsEpisode({ episodes }: Release, episode: number): boolean {
  return episodes === null || episodes.includes(episode);
}

/** "Dec 1, 2026" */
export function formatUploadDate(iso: string): string {
  const raw = iso.trim();
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  const date = dateOnly
    ? new Date(Date.UTC(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3])))
    : new Date(raw);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    ...(dateOnly ? { timeZone: 'UTC' } : {}),
  });
}

export function describeQuality({ resolution }: Release): string {
  if (!resolution) return 'Quality not known';
  return resolution === 2160 ? '4K' : `${resolution}p`;
}

/** Missing subtitles are listed as a problem. */
export function describeLanguage(
  { audio, subtitles }: Release,
  needsSubtitles: boolean,
  language: string
): string[] {
  const facts: string[] = [];
  if (audio === 'original') facts.push('Original audio');
  if (audio === 'dual') facts.push('Original audio and dub');
  if (needsSubtitles && subtitles === 'wanted') facts.push(`${language} subtitles`);
  if (needsSubtitles && subtitles === 'unknown') facts.push('Subtitles not known');
  return facts;
}

export function listProblems(
  problems: ReleaseProblem[],
  season: SeasonChoice,
  language: string
): string[] {
  return problems.flatMap((p) => {
    if (p === 'noSubtitles') return `No ${language} subtitles`;
    if (p === 'unconfirmed') return `${season === 0 ? 'Special' : 'Season'} not certain`;
    return PROBLEM_LABELS[p] ?? [];
  });
}

export function getInstalledSizeGB(
  item: MediaItem,
  season: SeasonChoice,
  only: number[] | null = null
): number | null {
  if (season === null) {
    return item.libraryStatus === 'ready' && item.sizeGB && item.sizeGB > 0 ? item.sizeGB : null;
  }
  const episodes =
    item.episodes?.filter((ep) => isInSeason(ep, season) && (!only || only.includes(ep.number))) ??
    [];
  const sum = episodes.reduce(
    (total, ep) => (ep.downloaded && ep.sizeGB && ep.sizeGB > 0 ? total + ep.sizeGB : total),
    0
  );
  return sum > 0 ? sum : null;
}

export function formatInstalledBadge(installedGB: number | null | undefined): string {
  return installedGB && installedGB > 0 ? `${formatGB(installedGB)} installed` : 'Installed';
}

export function getReleaseActionLabel(isDownloading: boolean, isReplacing: boolean): string {
  if (isDownloading) return isReplacing ? 'Replacing' : 'Downloading';
  return isReplacing ? 'Replace' : 'Download';
}
