import type { JoinedSeasons, MediaFormat } from './media';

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
  /** Which AniList entry it was started for. */
  entryId?: number;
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
  /** Wanted episodes that were in none of the releases. */
  missing?: number[];
  sizeGB?: number;
  progressPct?: number;
  speedMBs?: number;
  etaSeconds?: number;
  seeders?: number;
  episodes: DownloadEpisode[];
  subtitles?: 'searching' | 'found' | 'missing';
  replacing?: boolean;
  /** How many episodes of it are in the library. */
  installedCount?: number;
  isCancelling?: boolean;
  /** Of its title, when that is known. */
  joined?: JoinedSeasons;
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
  | 'moreThanSeason'
  | 'unconfirmed';

export interface Release {
  id: string;
  title: string;
  indexer: string;
  sizeGB: number;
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
  /** About how many episodes there are, to tell how big a part of them is. */
  videoCount: number;
  problems: ReleaseProblem[];
}

/** What a release holds of one season. */
export interface ReleaseContents {
  /** One for each file, which can hold more than one episode. */
  files: { episodes: number[]; sizeGB: number }[];
  /** Videos that are no known episode. */
  unknown: { name: string; sizeGB: number }[];
}

/** What to download: releases, and which of their episodes. Null for everything of the season. */
export interface DownloadStart {
  picks: { releaseId: string; episodes: number[] | null }[];
  replace?: boolean;
  replacing?: boolean;
}

export interface ReleaseSearchState {
  /** Best first. */
  releases: Release[];
  /** False when the original language is the chosen subtitle language. */
  needsSubtitles: boolean;
  sites: { name: string; state: 'searching' | 'done' | 'failed' }[];
  finished: boolean;
}
