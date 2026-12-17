import path from 'node:path';
import { readJsonFile, writeJsonFile } from './jsonFile.js';

export type AddedDateMediaType = 'movie' | 'tv';

/**
 * Persists the original Date Added timestamp for titles whose release is replaced,
 * so Jellyfin creating a new item ID does not reset Date Added to "just now".
 */
export class AddedDateStore {
  private readonly filePath: string;
  private dates = new Map<string, string>();

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'added-dates.json');
    this.load();
  }

  private key(mediaType: AddedDateMediaType, tmdbId: number): string {
    return `${mediaType}:${tmdbId}`;
  }

  private load() {
    const saved = readJsonFile(this.filePath);
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return;
    for (const [k, v] of Object.entries(saved as Record<string, unknown>)) {
      if (typeof v === 'string' && v.trim()) {
        this.dates.set(k, v);
      }
    }
  }

  private save() {
    writeJsonFile(this.filePath, Object.fromEntries(this.dates));
  }

  get(mediaType: AddedDateMediaType, tmdbId: number): string | undefined {
    if (tmdbId <= 0) return undefined;
    return this.dates.get(this.key(mediaType, tmdbId));
  }

  /**
   * Stores the original addedAt timestamp if none is recorded yet.
   * Subsequent calls for the same title keep the earliest preserved timestamp.
   */
  preserve(mediaType: AddedDateMediaType, tmdbId: number, addedAt: string): string | undefined {
    if (tmdbId <= 0) return undefined;
    const key = this.key(mediaType, tmdbId);
    const existing = this.dates.get(key);
    if (existing) return existing;
    const clean = addedAt.trim();
    if (!clean) return undefined;
    this.dates.set(key, clean);
    this.save();
    return clean;
  }

  remove(mediaType: AddedDateMediaType, tmdbId: number): boolean {
    if (tmdbId <= 0) return false;
    const deleted = this.dates.delete(this.key(mediaType, tmdbId));
    if (deleted) this.save();
    return deleted;
  }
}
