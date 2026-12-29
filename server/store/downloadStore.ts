import type { Followed } from '../services/animeFollower.js';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { Release } from '../services/downloads/releaseReader.js';
import type { WantedFile } from '../services/downloads/torrentFiles.js';
import type { DownloadTarget } from '../services/downloads/arrTitles.js';
import type { KeptTitle } from '../services/keptTitle.js';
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
  release: Release;
  files: WantedFile[];
  /** Subtitle file indexes selected alongside the video files in this part. */
  subtitleIndexes?: number[];
  imported: boolean;
  /** Files in the library, as Sonarr or Radarr numbers them. */
  libraryFileIds: number[];
}

export interface SavedReleaseRef {
  id: string;
  title: string;
  indexer: string;
  sizeGB: number;
  seasons: number[];
  episodes: number[] | null;
  confirmed: boolean;
  infoHash?: string;
  magnetUrl?: string;
}

/** A release the admin picked, and what of it. */
export interface DownloadPick {
  releaseId: string;
  /** Exactly these are downloaded. Null for everything of the season in it, and for movies. */
  episodes: number[] | null;
  /** Kept so that trying again works after a restart, when the search is forgotten. */
  release?: SavedReleaseRef;
}

export interface DownloadRecord {
  id: string;
  target: DownloadTarget;
  /** Null for movies. */
  season: number | null;
  /** Seasons that come from the same release. Each gets its own download once the files are checked. */
  alsoSeasons?: number[];
  /** Id in Sonarr or Radarr. */
  arrId?: number;
  step: DownloadStep;
  startedAt: number;
  changedAt: number;
  /** More than one when no single release has every episode. */
  picks: DownloadPick[];
  /** The episodes of the season it holds, null for all of them and for movies. */
  episodes: number[] | null;
  /** One torrent for each picked release. */
  parts: DownloadPart[];
  /** Wanted episodes that were in none of the releases. */
  missing?: number[];
  /** What went wrong. */
  reason?: string;
  /** False when the original language is the chosen subtitle language. */
  needsSubtitles?: boolean;
  subtitles?: SubtitleState;
  /** True when replacing an already-installed movie or season release. */
  replacing?: boolean;
  /** Downloads of Sonarr and Radarr that end once the files of this one are checked. */
  endsOthers?: { seasons: number[]; torrentHashes: string[] }[];
  /** This download made Sonarr wait for the next episodes of the season. */
  followsSeason?: boolean;
  /** The same for the AniList entries of an anime. */
  follows?: Followed;
  /** Keeps a replaced title in the library when a cancel leaves no files of it. */
  kept?: KeptTitle;
}

/** Downloads that were saved when they always had one release. */
type EarlierRecord = DownloadRecord & { pickedId?: string; pickedRelease?: SavedReleaseRef };

function withPicks({ pickedId, pickedRelease, ...record }: EarlierRecord): DownloadRecord {
  if (record.picks || !pickedId) return { ...record, picks: record.picks ?? [] };
  // Specials were always picked by their number
  const episodes = record.season === 0 ? record.episodes : null;
  return { ...record, picks: [{ releaseId: pickedId, episodes, release: pickedRelease }] };
}

interface SavedDownloads {
  ownerTag: string;
  records: DownloadRecord[];
  /** Series that were only added to Sonarr to read release names, with the time of that. */
  temporarySeries: [seriesId: number, addedAt: number][];
}

/** Keeps running downloads and their result, so that a restart does not lose them. */
export class DownloadStore {
  private readonly filePath: string;
  /** Marks the torrents of this server, so that it never removes those of another one. */
  readonly ownerTag: string;
  readonly records: Map<string, DownloadRecord>;
  readonly temporarySeries: Map<number, number>;

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'downloads.json');
    const raw = readJsonFile(this.filePath);
    const saved =
      raw && typeof raw === 'object' && !Array.isArray(raw)
        ? (raw as Partial<SavedDownloads>)
        : null;

    const validRecords: [string, DownloadRecord][] = [];
    if (Array.isArray(saved?.records)) {
      for (const r of saved.records) {
        if (r && typeof r === 'object' && !Array.isArray(r) && typeof r.id === 'string' && r.id) {
          validRecords.push([r.id, withPicks(r)]);
        }
      }
    }
    this.records = new Map(validRecords);

    const validTemp: [number, number][] = [];
    if (Array.isArray(saved?.temporarySeries)) {
      for (const entry of saved.temporarySeries) {
        if (
          Array.isArray(entry) &&
          entry.length === 2 &&
          typeof entry[0] === 'number' &&
          Number.isFinite(entry[0]) &&
          typeof entry[1] === 'number' &&
          Number.isFinite(entry[1])
        ) {
          validTemp.push([entry[0], entry[1]]);
        }
      }
    }
    this.temporarySeries = new Map(validTemp);

    const savedTag = typeof saved?.ownerTag === 'string' ? saved.ownerTag : '';
    this.ownerTag = savedTag || `yotsuba-${randomUUID().slice(0, 8)}`;
    if (!savedTag) this.save();
  }

  save(): void {
    const data: SavedDownloads = {
      ownerTag: this.ownerTag,
      records: [...this.records.values()],
      temporarySeries: [...this.temporarySeries],
    };
    writeJsonFile(this.filePath, data);
  }
}
