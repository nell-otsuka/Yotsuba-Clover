import path from 'node:path';
import { RankedRelease } from '../services/downloads/releaseRanking.js';
import { WantedFile } from '../services/downloads/torrentFiles.js';
import { DownloadTarget } from '../services/downloads/arrTitles.js';
import { readJsonFile, writeJsonFile } from './jsonFile.js';

export type DownloadStep =
  | 'searching'
  | 'checking'
  | 'waiting'
  | 'downloading'
  | 'importing'
  | 'ready'
  | 'failed';

export type SubtitleState = 'searching' | 'found' | 'missing';

export interface DownloadPart {
  hash: string;
  release: RankedRelease;
  files: WantedFile[];
  imported: boolean;
  /** Files in the library, as Sonarr or Radarr numbers them. */
  libraryFileIds: number[];
}

export interface DownloadRecord {
  id: string;
  target: DownloadTarget;
  /** Null for movies. */
  season: number | null;
  /** Id in Sonarr or Radarr. */
  arrId?: number;
  step: DownloadStep;
  startedAt: number;
  changedAt: number;
  /** The release the admin picked. */
  pickedId: string;
  /** The episodes of the season it holds, null for all of them and for movies. */
  episodes: number[] | null;
  /** One torrent for a whole season, or one for each episode. */
  parts: DownloadPart[];
  /** Something worth knowing that does not stop the download. */
  note?: string;
  /** What went wrong. */
  reason?: string;
  /** False for English-original titles where English subtitles are not required. */
  needsSubtitles?: boolean;
  subtitles?: SubtitleState;
  /** True when replacing an already-installed movie or season release. */
  replacing?: boolean;
}

interface SavedDownloads {
  records: DownloadRecord[];
  /** Series that were only added to Sonarr to read release names, with the time of that. */
  temporarySeries: [seriesId: number, addedAt: number][];
}

/** Keeps running downloads and their result, so that a restart does not lose them. */
export class DownloadStore {
  private readonly filePath: string;
  readonly records: Map<string, DownloadRecord>;
  readonly temporarySeries: Map<number, number>;

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'downloads.json');
    const saved = readJsonFile(this.filePath) as Partial<SavedDownloads> | null;
    this.records = new Map((saved?.records ?? []).map((r) => [r.id, r]));
    this.temporarySeries = new Map(saved?.temporarySeries ?? []);
  }

  save(): void {
    const data: SavedDownloads = {
      records: [...this.records.values()],
      temporarySeries: [...this.temporarySeries],
    };
    writeJsonFile(this.filePath, data);
  }
}
