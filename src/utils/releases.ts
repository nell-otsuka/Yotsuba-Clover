import { MediaItem, Release, ReleaseProblem } from '../types';
import { formatEpisodes, formatGB, formatNumbers } from './downloads';
import { SeasonGroup } from './seasons';

export type QualityFilter = 'all' | '2160' | '1080' | '720';
export type SubtitleFilter = 'all' | 'english';
export type ContentFilter = 'all' | 'whole' | 'single';
export type ReleaseSort = 'seeders' | 'size';

export interface ReleaseFilters {
  quality: QualityFilter;
  subtitles: SubtitleFilter;
  content: ContentFilter;
  sort: ReleaseSort;
}

export const NO_FILTERS: ReleaseFilters = {
  quality: 'all',
  subtitles: 'all',
  content: 'all',
  sort: 'seeders',
};

const PROBLEM_LABELS: Partial<Record<ReleaseProblem, string>> = {
  dubbed: 'Dub only',
  burnedIn: 'Subtitles in the picture',
  noEnglishSubtitles: 'No English subtitles',
  fewSeeders: 'Few seeders',
  tooBig: 'Not enough space',
  unconfirmed: 'Season not certain',
};

export function filterReleases(
  releases: Release[],
  filters: ReleaseFilters,
  preserveOrder = false
): Release[] {
  const shown = releases.filter(
    (r) =>
      (filters.quality === 'all' || r.resolution === Number(filters.quality)) &&
      (filters.subtitles === 'all' || r.subtitles === 'english') &&
      (filters.content === 'all' || (r.episodes === null) === (filters.content === 'whole'))
  );
  if (preserveOrder) return shown;
  if (filters.sort === 'size') return shown.sort((a, b) => a.needsGB - b.needsGB);
  return shown.sort((a, b) => b.seeders - a.seeders || a.needsGB - b.needsGB);
}

/** Keeps rows where they are while more are coming in, so that nothing moves under the pointer. */
export function holdsEpisode({ episodes }: Release, episode: number): boolean {
  return episodes === null || episodes.includes(episode);
}

/**
 * "A better version needs 4.0 GB, 3.0 GB is free." when the disk keeps out a release that
 * ranks above Best choice. The releases come best first.
 */
export function describeMissingSpace(
  releases: Release[],
  bestId: string | undefined,
  needSpaceIds: string[],
  freeGB: number | null
): string | null {
  const better = releases.findIndex((r) => needSpaceIds.includes(r.id));
  const best = releases.findIndex((r) => r.id === bestId);
  if (better === -1 || freeGB === null || (best !== -1 && best < better)) return null;
  return `A better version needs ${formatGB(releases[better].needsGB)}, ${formatGB(freeGB)} is free.`;
}

export function keepOrder(shownIds: string[], releases: Release[]): Release[] {
  const byId = new Map(releases.map((r) => [r.id, r]));
  const known = new Set(shownIds);
  return [
    ...shownIds.flatMap((id) => byId.get(id) ?? []),
    ...releases.filter((r) => !known.has(r.id)),
  ];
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

/** Answers an empty text for movies. */
export function describeContent({ seasons, episodes }: Release): string {
  if (seasons.length === 0) return '';
  if (seasons.length > 1) return `Seasons ${formatNumbers(seasons)}`;
  return episodes ? formatEpisodes(episodes) : 'Whole season';
}

/** Missing English subtitles are listed as a problem. */
export function describeLanguage({ audio, subtitles }: Release, needsSubtitles: boolean): string[] {
  const facts: string[] = [];
  if (audio === 'original') facts.push('Original audio');
  if (audio === 'dual') facts.push('Original audio and dub');
  if (needsSubtitles && subtitles === 'english') facts.push('English subtitles');
  if (needsSubtitles && subtitles === 'unknown') facts.push('Subtitles not known');
  return facts;
}

export function listProblems(release: Release): string[] {
  return release.problems.flatMap((p) => PROBLEM_LABELS[p] ?? []);
}

export function getInstalledSizeGB(
  item: MediaItem,
  season: number | null,
  seasonGroup?: Pick<SeasonGroup, 'episodes'>
): number | null {
  if (season === null) {
    return item.libraryStatus === 'ready' && item.sizeGB && item.sizeGB > 0 ? item.sizeGB : null;
  }
  if (!seasonGroup) return null;
  const sum = seasonGroup.episodes.reduce(
    (total, ep) => (ep.downloaded && ep.sizeGB && ep.sizeGB > 0 ? total + ep.sizeGB : total),
    0
  );
  return sum > 0 ? sum : null;
}

export function formatInstalledBadge(installedGB: number | null | undefined): string {
  return installedGB && installedGB > 0 ? `Installed · ${formatGB(installedGB)}` : 'Installed';
}

export function getReleaseActionLabel(isDownloading: boolean, isReplacing: boolean): string {
  if (isDownloading) return isReplacing ? 'Replacing' : 'Downloading';
  return isReplacing ? 'Replace' : 'Download';
}
