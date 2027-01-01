import type {
  Download,
  DownloadEpisode,
  DownloadStep,
  JoinedSeasons,
  MediaItem,
} from '../types';
import { formatDurationMinutes, formatSeason, isExtraSpecial, shownNumber } from './format';

const STEP_LABELS: Record<DownloadStep, string> = {
  searching: 'Looking for a release',
  checking: 'Checking the files',
  waiting: 'Waiting to start',
  downloading: 'Downloading',
  importing: 'Adding to the library',
  ready: 'Ready to watch',
  failed: 'Download failed',
};

const REPLACING_STEP_LABELS: Record<DownloadStep, string> = {
  searching: 'Looking for a release',
  checking: 'Checking the files',
  waiting: 'Waiting to start',
  downloading: 'Downloading the new release',
  importing: 'Replacing the old release',
  ready: 'Release replaced',
  failed: 'Replacement failed',
};

/** Fits on a poster. */
export const SHORT_LABELS: Record<DownloadStep, string> = {
  searching: 'Searching',
  checking: 'Checking',
  waiting: 'Waiting',
  downloading: 'Downloading',
  importing: 'Adding',
  ready: 'Ready',
  failed: 'Failed',
};

export function describeStep(download: Download, language: string): string {
  if (download.isCancelling) return download.step === 'failed' ? 'Removing' : 'Cancelling';
  if (download.isStuck) return 'Stuck';
  if (download.step === 'ready' && download.subtitles === 'missing')
    return `No ${language} subtitles yet`;
  if (download.step === 'ready' && download.subtitles === 'searching') {
    return download.replacing
      ? `Release replaced, looking for ${language} subtitles`
      : `Ready to watch, looking for ${language} subtitles`;
  }
  const isActive = download.step === 'waiting' || download.step === 'downloading';
  const labels = download.replacing ? REPLACING_STEP_LABELS : STEP_LABELS;
  return (isActive && download.detail) || labels[download.step];
}

/** "1-3, 5" */
export function formatNumbers(numbers: number[]): string {
  const ranges: [number, number][] = [];
  for (const n of [...numbers].sort((a, b) => a - b)) {
    const last = ranges[ranges.length - 1];
    if (last && n <= last[1] + 1) last[1] = n;
    else ranges.push([n, n]);
  }
  return ranges.map(([from, to]) => (from === to ? `${from}` : `${from}-${to}`)).join(', ');
}

/** "Season 1" or "Seasons 1-5" */
export function formatSeasons(seasons: number[]): string {
  if (seasons.length === 1) return formatSeason(seasons[0]);
  return `Seasons ${formatNumbers(seasons)}`;
}

/** "Episodes 1-3", or "Special 7" when they belong to no season. */
export function formatEpisodes(numbers: number[], season: number | null = null): string {
  const what = season === 0 ? 'Special' : 'Episode';
  return `${numbers.length === 1 ? what : `${what}s`} ${formatNumbers(numbers)}`;
}

/** The same with the numbers they are shown with. */
export function describeEpisodes(
  numbers: number[],
  season: number,
  joined?: JoinedSeasons
): string {
  if (season !== 0) {
    return formatEpisodes(
      numbers.map((n) => shownNumber({ joined }, n, season)),
      season
    );
  }
  const counted = numbers.filter((n) => !isExtraSpecial({ joined }, 0, n));
  const extra = numbers.filter((n) => isExtraSpecial({ joined }, 0, n));
  return [
    counted.length > 0 &&
      formatEpisodes(
        counted.map((n) => shownNumber({ joined }, n, 0)),
        1
      ),
    extra.length > 0 && formatEpisodes(extra, 0),
  ]
    .filter((part) => typeof part === 'string')
    .join(', ');
}

/** "Show Season 2", "Show Season 1 Episodes 1-3" or just the movie. */
export function nameDownload(download: Download): string {
  const { title, season, alsoSeasons, episodes, joined } = download;
  if (season === null) return title;
  const numbers = episodes.map((e) => e.number);
  // A whole season is said by its name, not by every number in it
  const named = (season === 0 && !joined?.[0]) || numbers.length < 3 ? numbers : [];
  return [title, ...describePart(season, alsoSeasons, named, joined)].join(' ');
}

/** The season and episodes a download is for. Specials have no season to name. */
export function describePart(
  season: number,
  alsoSeasons: number[] = [],
  episodes: number[] = [],
  joined?: JoinedSeasons
): string[] {
  if (joined?.[season]) {
    const whole = [season, ...alsoSeasons].flatMap((s) => {
      const run = joined[s];
      if (!run) return [];
      if (run.numbers) return [...new Set(Object.values(run.numbers))];
      const start = Math.max(1, run.from);
      return Array.from({ length: Math.max(0, run.to - start + 1) }, (_, i) => start + i);
    });
    const isPart = episodes.length > 0 && alsoSeasons.length === 0;
    return [isPart ? describeEpisodes(episodes, season, joined) : formatEpisodes(whole)];
  }
  return [
    (season > 0 || episodes.length === 0) && formatSeasons([season, ...alsoSeasons]),
    episodes.length > 0 && formatEpisodes(episodes, season),
  ].filter((part) => typeof part === 'string');
}

/** "Season 2", or "Episodes 14-24" when it is only a part of one run. */
export function nameSeason({ joined }: Pick<MediaItem, 'joined'>, season: number): string {
  return describePart(season, [], [], joined).join(' ');
}

/** "4 of 24 episodes complete", or "24 episodes" when none have finished. */
export function formatEpisodeProgressSummary(episodes: DownloadEpisode[]): string {
  const total = episodes.length;
  if (total === 0) return '';
  const complete = episodes.filter((e) => (e.progressPct ?? 0) >= 100).length;
  const label = `${total} ${total === 1 ? 'episode' : 'episodes'}`;
  return complete > 0 ? `${complete} of ${label} complete` : label;
}

export function formatDuration(seconds: number): string {
  return formatDurationMinutes(Math.max(1, Math.ceil(seconds / 60)));
}

export function formatElapsed(seconds: number): string {
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

/** At most one decimal, and never a zero: `28.8`, `500`. */
const round = (value: number) => Number(value.toFixed(1));

export function formatGB(value: number): string {
  return value >= 1024 ? `${round(value / 1024)} TB` : `${round(value)} GB`;
}

export function formatSpeed(speedMBs: number): string {
  if (!Number.isFinite(speedMBs) || speedMBs <= 0) return '0 KB/s';
  if (speedMBs < 1) return `${Math.max(1, Math.round(speedMBs * 1024))} KB/s`;
  return `${round(speedMBs)} MB/s`;
}

export function formatAgo(date: string, now = Date.now()): string {
  const minutes = Math.floor((now - Date.parse(date)) / 60_000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'Yesterday' : `${days} days ago`;
}
