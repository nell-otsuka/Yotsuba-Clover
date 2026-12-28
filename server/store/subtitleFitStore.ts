import path from 'node:path';
import { readJsonFile, writeJsonFile } from './jsonFile.js';

const STATUSES = ['fits', 'fixed', 'partial', 'unknown', 'wrong'] as const;
export type SubtitleFitStatus = (typeof STATUSES)[number];

export interface SubtitleFitEntry {
  status: SubtitleFitStatus;
  language: string;
  /** Bazarr's path and the size tell when the file was replaced. */
  path: string;
  size: number;
}

interface Saved {
  tracks: Record<string, Record<string, SubtitleFitEntry>>;
  /** Search results that turned out to be for another video, per item. */
  rejected: Record<string, string[]>;
}

/** Remembers which subtitle files match the speech of their video. */
export class SubtitleFitStore {
  private readonly filePath: string;
  private readonly saved: Saved = { tracks: {}, rejected: {} };

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'subtitle-fits.json');
    const raw = readJsonFile(this.filePath) as Partial<Saved> | null;
    for (const [itemId, tracks] of Object.entries(raw?.tracks ?? {})) {
      const valid = Object.entries(tracks ?? {}).filter(
        ([, e]) => STATUSES.includes(e?.status) && typeof e.path === 'string'
      );
      if (valid.length > 0) this.saved.tracks[itemId] = Object.fromEntries(valid);
    }
    for (const [itemId, keys] of Object.entries(raw?.rejected ?? {})) {
      if (Array.isArray(keys)) this.saved.rejected[itemId] = keys.map(String);
    }
  }

  get(itemId: string, trackKey: string): SubtitleFitEntry | undefined {
    return this.saved.tracks[itemId]?.[trackKey];
  }

  set(itemId: string, trackKey: string, entry: SubtitleFitEntry): void {
    (this.saved.tracks[itemId] ??= {})[trackKey] = entry;
    this.save();
  }

  /** Forgets a subtitle file that was deleted or put back. */
  remove(itemId: string, trackKey: string): void {
    const tracks = this.saved.tracks[itemId];
    if (!tracks?.[trackKey]) return;
    delete tracks[trackKey];
    if (Object.keys(tracks).length === 0) delete this.saved.tracks[itemId];
    this.save();
  }

  /** Forgets everything about videos that were deleted or replaced. */
  removeItems(itemIds: string[]): void {
    const { tracks, rejected } = this.saved;
    const known = itemIds.filter((id) => tracks[id] || rejected[id]);
    if (known.length === 0) return;
    for (const id of known) {
      delete tracks[id];
      delete rejected[id];
    }
    this.save();
  }

  /** Forgets files that are gone, so a new file with the same name is checked again. */
  keepOnly(files: { path: string; size: number }[]): void {
    const present = new Set(files.map((f) => `${f.path}|${f.size}`));
    let changed = false;
    for (const [itemId, tracks] of Object.entries(this.saved.tracks)) {
      for (const [key, e] of Object.entries(tracks)) {
        if (present.has(`${e.path}|${e.size}`)) continue;
        delete tracks[key];
        changed = true;
      }
      if (Object.keys(tracks).length === 0) delete this.saved.tracks[itemId];
    }
    if (changed) this.save();
  }

  isKnown(file: { path: string; size: number }): boolean {
    return Object.values(this.saved.tracks).some((tracks) =>
      Object.values(tracks).some((e) => e.path === file.path && e.size === file.size)
    );
  }

  reject(itemId: string, candidate: string): void {
    const keys = (this.saved.rejected[itemId] ??= []);
    if (!keys.includes(candidate)) keys.push(candidate);
    this.save();
  }

  isRejected(itemId: string, candidate: string): boolean {
    return this.saved.rejected[itemId]?.includes(candidate) ?? false;
  }

  private save(): void {
    writeJsonFile(this.filePath, this.saved);
  }
}
