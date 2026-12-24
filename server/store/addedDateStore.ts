import path from 'node:path';
import { readJsonFile, writeJsonFile } from './jsonFile.js';

export type AddedDateMediaType = 'movie' | 'tv';

export interface AddedDateEntry {
  addedAt: string;
  sourceJellyfinId?: string;
}

/**
 * Persists the original Date Added timestamp for titles whose release is replaced,
 * so Jellyfin creating a new item ID does not reset Date Added to "just now".
 */
export class AddedDateStore {
  private readonly filePath: string;
  private dates = new Map<string, AddedDateEntry>();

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
        this.dates.set(k, { addedAt: v.trim() });
      } else if (v && typeof v === 'object' && !Array.isArray(v)) {
        const record = v as Record<string, unknown>;
        if (typeof record.addedAt === 'string' && record.addedAt.trim()) {
          const sourceJellyfinId =
            typeof record.sourceJellyfinId === 'string' && record.sourceJellyfinId.trim()
              ? record.sourceJellyfinId.trim()
              : undefined;
          this.dates.set(k, {
            addedAt: record.addedAt.trim(),
            ...(sourceJellyfinId ? { sourceJellyfinId } : {}),
          });
        }
      }
    }
  }

  private save() {
    writeJsonFile(this.filePath, Object.fromEntries(this.dates));
  }

  get(mediaType: AddedDateMediaType, tmdbId: number): string | undefined {
    if (tmdbId <= 0) return undefined;
    return this.dates.get(this.key(mediaType, tmdbId))?.addedAt;
  }

  getEntry(mediaType: AddedDateMediaType, tmdbId: number): AddedDateEntry | undefined {
    if (tmdbId <= 0) return undefined;
    const entry = this.dates.get(this.key(mediaType, tmdbId));
    return entry ? { ...entry } : undefined;
  }

  /**
   * Stores the original addedAt timestamp and source Jellyfin ID if none is recorded yet.
   * Subsequent calls keep the earliest valid addedAt timestamp and update sourceJellyfinId
   * when provided.
   */
  preserve(
    mediaType: AddedDateMediaType,
    tmdbId: number,
    addedAt: string,
    sourceJellyfinId?: string
  ): string | undefined {
    if (tmdbId <= 0) return undefined;
    const key = this.key(mediaType, tmdbId);
    const clean = addedAt.trim();
    const cleanSourceId = sourceJellyfinId?.trim() || undefined;
    const existing = this.dates.get(key);
    if (existing) {
      let changed = false;
      if (clean) {
        const existingMs = Date.parse(existing.addedAt);
        const candidateMs = Date.parse(clean);
        if (Number.isFinite(existingMs) && Number.isFinite(candidateMs) && candidateMs < existingMs) {
          existing.addedAt = clean;
          changed = true;
        }
      }
      if (cleanSourceId && existing.sourceJellyfinId !== cleanSourceId) {
        existing.sourceJellyfinId = cleanSourceId;
        changed = true;
      }
      if (changed) this.save();
      return existing.addedAt;
    }
    if (!clean) return undefined;
    this.dates.set(key, {
      addedAt: clean,
      ...(cleanSourceId ? { sourceJellyfinId: cleanSourceId } : {}),
    });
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
