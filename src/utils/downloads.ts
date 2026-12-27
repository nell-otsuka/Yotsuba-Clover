import type {
  Download,
  DownloadEpisode,
  DownloadStep,
  JoinedSeasons,
  MediaFormat,
  MediaItem,
  RecentImport,
  SeasonChoice,
} from '../types';
import {
  formatDurationMinutes,
  formatSeason,
  isMovieFormat,
  shownNumber,
  shownSeason,
} from './format';

const RUNNING_STEPS: DownloadStep[] = [
  'searching',
  'checking',
  'waiting',
  'downloading',
  'importing',
];
/** Jellyfin needs a moment before it knows a new file. */
const SCAN_MS = 10 * 60_000;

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
const SHORT_LABELS: Record<DownloadStep, string> = {
  searching: 'Searching',
  checking: 'Checking',
  waiting: 'Waiting',
  downloading: 'Downloading',
  importing: 'Adding',
  ready: 'Ready',
  failed: 'Failed',
};

interface TitleRef {
  tmdbId: number;
  format: MediaFormat;
}

export interface DownloadSummary {
  label: string;
  needsAttention: boolean;
  progressPct?: number;
}

export function isSameTitle(a: TitleRef, b: TitleRef): boolean {
  return (
    a.tmdbId > 0 && a.tmdbId === b.tmdbId && isMovieFormat(a.format) === isMovieFormat(b.format)
  );
}

export function isRunning(download: Download): boolean {
  return RUNNING_STEPS.includes(download.step);
}

export function needsAttention(download: Download): boolean {
  return (
    !download.isCancelling &&
    (download.isStuck ||
      download.step === 'failed' ||
      (download.step === 'ready' && download.subtitles === 'missing'))
  );
}

/** Finished downloads are only worth a card while something about them needs attention. */
export function isOpen(download: Download): boolean {
  return download.step !== 'ready' || download.subtitles === 'missing';
}

/** Only while the torrent is active. Before and after that, a percentage says nothing. */
export function getProgress(download: Download): number | undefined {
  const { step, progressPct, isCancelling } = download;
  if (isCancelling) return undefined;
  return step === 'waiting' || step === 'downloading' ? progressPct : undefined;
}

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

/** Specials belong to no season. */
export function isInSeason(
  { season: own = 1 }: { season?: number },
  season: SeasonChoice
): boolean {
  return season === 'all' ? own > 0 : own === season;
}

export function isReplacingRelease(
  item: MediaItem,
  season: SeasonChoice,
  episodes?: number[] | null
): boolean {
  if (item.libraryStatus !== 'ready') return false;
  if (season === null) return true;
  const seasonEpisodes = item.episodes?.filter((ep) => isInSeason(ep, season)) ?? [];
  if (episodes && episodes.length > 0) {
    const targeted = new Set(episodes);
    return seasonEpisodes.some((ep) => targeted.has(ep.number) && ep.downloaded);
  }
  return seasonEpisodes.some((ep) => ep.downloaded);
}

export function attachDownloads(items: MediaItem[], downloads: Download[]): MediaItem[] {
  if (downloads.length === 0) return items;
  return items.map((item) => {
    const own = downloads.filter((d) => isSameTitle(d, item));
    return own.length > 0 ? { ...item, downloads: own } : item;
  });
}

/** Series with a season that just started and that nobody is downloading yet. */
export function listNewSeasons(items: MediaItem[]): (MediaItem & { newSeason: number })[] {
  return items.filter(
    (item): item is MediaItem & { newSeason: number } =>
      item.newSeason !== undefined &&
      item.libraryStatus === 'ready' &&
      listSeasonDownloads(item.downloads, item.newSeason).length === 0
  );
}

/** The running downloads of one season. Several episodes can download side by side. */
export function listSeasonDownloads(
  downloads: Download[] | undefined,
  season: SeasonChoice
): Download[] {
  const holds = (d: Download) =>
    season === 'all' ||
    d.season === season ||
    (season !== null && Boolean(d.alsoSeasons?.includes(season)));
  return downloads?.filter((d) => holds(d) && isRunning(d)) ?? [];
}

/** Whether a download belongs to a season as it is shown. */
export function isInShownSeason(
  item: MediaItem,
  { season, alsoSeasons = [] }: Download,
  shown: number
): boolean {
  return season !== null && [season, ...alsoSeasons].some((s) => shownSeason(item, s) === shown);
}

/** A download whose episodes are not known yet may hold any of them. */
export function isEpisodeDownloading(running: Download[], episode: number): boolean {
  return running.some(
    (d) => d.episodes.length === 0 || d.episodes.some((e) => e.number === episode)
  );
}

/** Where an episode on its way stands, like "Downloading 40%", or null when it is not. */
export function describeEpisodeDownload(running: Download[], episode: number): string | null {
  const own = running.filter((d) => isEpisodeDownloading([d], episode));
  const download = own.find((d) => !d.isStuck) ?? own[0];
  if (!download) return null;
  if (download.isCancelling) return download.step === 'failed' ? 'Removing' : 'Cancelling';
  if (download.isStuck) return 'Stuck';
  const pct = download.episodes.find((e) => e.number === episode)?.progressPct;
  if (download.step !== 'downloading' || pct === undefined) return SHORT_LABELS[download.step];
  return `Downloading ${pct}%`;
}

/** One short status for a title, also when several seasons are downloading. */
export function summarizeDownloads(downloads: Download[] | undefined): DownloadSummary | null {
  const running = downloads?.filter((d) => isRunning(d) && !d.isStuck) ?? [];
  if (running.length === 0) {
    const problem = downloads?.find((d) => needsAttention(d) && d.step !== 'ready');
    return problem
      ? { label: problem.isStuck ? 'Stuck' : SHORT_LABELS[problem.step], needsAttention: true }
      : null;
  }
  const known = running.flatMap((d) => getProgress(d) ?? []);
  if (known.length === 0) {
    return {
      label: running[0].replacing ? 'Replacing' : SHORT_LABELS[running[0].step],
      needsAttention: false,
    };
  }
  const progressPct = Math.floor(known.reduce((sum, pct) => sum + pct, 0) / known.length);
  return { label: `${progressPct}%`, needsAttention: false, progressPct };
}

/** For titles that only a download knows. The rest is filled in when the title opens. */
export function itemFromDownload({ tmdbId, format, title, poster }: Download): MediaItem {
  return {
    id: `download-${format}-${tmdbId}`,
    tmdbId,
    format,
    title,
    poster,
    category: format === 'tv' ? 'tv' : format === 'movie' ? 'movies' : 'anime',
    year: '',
    rating: 0,
    backdrop: '',
    overview: '',
    genres: [],
    runtimeMin: 0,
    releaseStatus: '',
    studio: '',
    libraryStatus: 'discover',
    inWatchlist: false,
    cast: [],
  };
}

/** Puts titles that are not in the library yet in front, so that their downloads can be seen there. */
export function addDownloadingTitles(items: MediaItem[], downloads: Download[]): MediaItem[] {
  const missing: Download[] = [];
  for (const d of downloads) {
    const isKnown = [...items, ...missing].some((known) => isSameTitle(known, d));
    if (d.tmdbId > 0 && d.step !== 'ready' && !isKnown) missing.push(d);
  }
  return [...attachDownloads(missing.map(itemFromDownload), downloads), ...items];
}

export interface RecentAddition extends RecentImport {
  /** Missing until Jellyfin knows the files. */
  item?: MediaItem;
}

/** Leaves out what was deleted again in the meantime. */
export function listRecentAdditions(
  imports: RecentImport[],
  items: MediaItem[],
  now = Date.now()
): RecentAddition[] {
  return imports.flatMap((entry) => {
    const item = items.find((i) => i.libraryStatus === 'ready' && isSameTitle(i, entry));
    return item || now - Date.parse(entry.addedAt) < SCAN_MS ? [{ ...entry, item }] : [];
  });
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
export function describeEpisodes(numbers: number[], season: number, joined?: JoinedSeasons): string {
  return formatEpisodes(numbers.map((n) => shownNumber({ joined }, n, season)), season);
}

/** "Show Season 2", "Show Season 1 Episodes 1-3" or just the movie. */
export function nameDownload(download: Download): string {
  const { title, season, alsoSeasons, episodes, joined } = download;
  if (season === null) return title;
  const numbers = episodes.map((e) => e.number);
  // A whole season is said by its name, not by every number in it
  const named = season === 0 || numbers.length < 3 ? numbers : [];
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
      const { from, to } = joined[s] ?? { from: 1, to: 0 };
      return Array.from({ length: to - from + 1 }, (_, i) => from + i);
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

export function hasEpisodeProgressDetails(download: Download): boolean {
  return (
    isRunning(download) &&
    download.episodes.length > 1 &&
    download.episodes.some((e) => e.progressPct !== undefined)
  );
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

function formatElapsed(seconds: number): string {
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

/** 3.4 GB of 8.0 GB, 11.2 MB/s, 7 min left and 63 seeders, with only what is known. */
export function describeNumbers(download: Download): string[] {
  const { elapsedSeconds, sizeGB, speedMBs, etaSeconds, seeders } = download;
  const progressPct = getProgress(download);
  return [
    elapsedSeconds !== undefined && formatElapsed(elapsedSeconds),
    sizeGB !== undefined &&
      (progressPct !== undefined
        ? `${formatGB((sizeGB * progressPct) / 100)} of ${formatGB(sizeGB)}`
        : formatGB(sizeGB)),
    speedMBs !== undefined && formatSpeed(speedMBs),
    etaSeconds !== undefined && `${formatDuration(etaSeconds)} left`,
    seeders !== undefined && `${seeders} ${seeders === 1 ? 'seeder' : 'seeders'}`,
  ].filter((fact) => typeof fact === 'string');
}
