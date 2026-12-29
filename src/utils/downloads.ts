import type { Download, MediaItem, RecentImport, SeasonChoice } from '../types';
import {
  formatDuration,
  formatElapsed,
  formatGB,
  formatSpeed,
  SHORT_LABELS,
} from './downloadFormatters';
import { findOwners, isSameTitle } from './cards';
import { shownSeason } from './format';

export { isSameTitle } from './cards';
export {
  describeEpisodes,
  describePart,
  describeStep,
  formatAgo,
  formatDuration,
  formatEpisodeProgressSummary,
  formatEpisodes,
  formatGB,
  formatNumbers,
  formatSeasons,
  formatSpeed,
  nameDownload,
  nameSeason,
} from './downloadFormatters';

const RUNNING_STEPS: Download['step'][] = [
  'searching',
  'checking',
  'waiting',
  'downloading',
  'importing',
];
/** Jellyfin needs a moment before it knows a new file. */
const SCAN_MS = 10 * 60_000;

export interface DownloadSummary {
  label: string;
  needsAttention: boolean;
  progressPct?: number;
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
  const own = new Map<MediaItem, Download[]>();
  for (const download of downloads) {
    for (const item of findOwners(items, download)) {
      own.set(item, [...(own.get(item) ?? []), download]);
    }
  }
  return items.map((item) => (own.has(item) ? { ...item, downloads: own.get(item) } : item));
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
  { season, alsoSeasons = [], episodes }: Download,
  shown: number
): boolean {
  return (
    season !== null &&
    [season, ...alsoSeasons].some((s) => shownSeason(item, s, episodes[0]?.number) === shown)
  );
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
export function itemFromDownload(download: Download): MediaItem {
  const { tmdbId, entryId, format, title, poster } = download;
  return {
    id: entryId ? `al-${entryId}` : `download-${format}-${tmdbId}`,
    ...(entryId ? { entryId } : {}),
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
    const item = findOwners(items.filter((i) => i.libraryStatus === 'ready'), entry)[0] as MediaItem | undefined;
    return item || now - Date.parse(entry.addedAt) < SCAN_MS ? [{ ...entry, item }] : [];
  });
}

export function hasEpisodeProgressDetails(download: Download): boolean {
  return (
    isRunning(download) &&
    download.episodes.length > 1 &&
    download.episodes.some((e) => e.progressPct !== undefined)
  );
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
