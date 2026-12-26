import { MediaFormat } from './media';

export type DownloadStep =
  'searching' | 'checking' | 'waiting' | 'downloading' | 'importing' | 'ready' | 'failed';

/** Null for movies, "all" for one release with every season of a series. */
export type SeasonChoice = number | 'all' | null;

export interface DownloadEpisode {
  number: number;
  progressPct?: number;
}

/** Numbers that no service knows are missing. */
export interface Download {
  id: string;
  startedBy: 'app' | 'sonarr' | 'radarr';
  tmdbId: number;
  format: MediaFormat;
  title: string;
  poster: string;
  /** Null for movies. */
  season: number | null;
  /** Other seasons that are checked together with this one. */
  alsoSeasons?: number[];
  step: DownloadStep;
  /** Only while there is no progress to show yet. */
  elapsedSeconds?: number;
  detail?: string;
  reason?: string;
  isStuck: boolean;
  release?: {
    title: string;
    resolution: number | null;
    source: string | null;
    group: string | null;
  };
  releaseCount: number;
  sizeGB?: number;
  progressPct?: number;
  speedMBs?: number;
  etaSeconds?: number;
  seeders?: number;
  episodes: DownloadEpisode[];
  subtitles?: 'searching' | 'found' | 'missing';
  replacing?: boolean;
  torrentHashes: string[];
}

export interface DownloadOverview {
  downloads: Download[];
  speedMBs: number | null;
  freeGB: number | null;
  /** Services that do not answer. */
  unreachable: string[];
}

export interface RecentImport {
  tmdbId: number;
  format: MediaFormat;
  title: string;
  season: number | null;
  episodes: number[];
  addedAt: string;
}

export type ReleaseProblem =
  | 'quality'
  | 'dubbed'
  | 'burnedIn'
  | 'noSubtitles'
  | 'unknownSubtitles'
  | 'fewSeeders'
  | 'tooBig'
  | 'moreThanSeason'
  | 'unconfirmed';

export interface Release {
  id: string;
  title: string;
  indexer: string;
  sizeGB: number;
  /** Less than the whole size when only one season of it is downloaded, and estimated then. */
  needsGB: number;
  seeders: number;
  /** When the site got it, null when the site does not say. */
  uploadedAt: string | null;
  resolution: number | null;
  source: string | null;
  group: string | null;
  audio: 'original' | 'dual' | 'dubbed' | 'unknown';
  subtitles: 'wanted' | 'other' | 'none' | 'unknown';
  /** Empty for movies. */
  seasons: number[];
  /** Null when it holds whole seasons. */
  episodes: number[] | null;
  /** About how many videos there are, when only one of them is wanted. */
  packSize?: number;
  problems: ReleaseProblem[];
}

export interface ReleaseSearchState {
  releases: Release[];
  /** Releases fit to be the Best choice, best first. */
  choiceIds: string[];
  /** Releases that would be fit too, if there was enough free space. */
  needSpaceIds: string[];
  /** False when the original language is the chosen subtitle language. */
  needsSubtitles: boolean;
  sites: { name: string; state: 'searching' | 'done' | 'failed' }[];
  finished: boolean;
}
