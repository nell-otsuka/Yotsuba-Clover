import path from 'node:path';
import type { CategoryTab } from '../types.js';
import { readJsonFile, writeJsonFile } from './jsonFile.js';

export type CatalogMediaType = 'movie' | 'tv';

export function catalogMediaType(
  format: CatalogMediaEntry['format']
): CatalogMediaType {
  return format === 'movie' || format === 'anime-movie' ? 'movie' : 'tv';
}

export function tmdbMediaKey(mediaType: CatalogMediaType, tmdbId: number): string {
  return `${mediaType}:${tmdbId}`;
}

export interface CatalogMediaEntry {
  id: string;
  /** Which AniList entry it is. Several of them can belong to one title. */
  entryId?: number;
  tmdbId: number;
  category: CategoryTab;
  format: 'anime-series' | 'anime-movie' | 'movie' | 'tv';
  title: string;
  originalTitle?: string;
  year: string;
  releaseDate?: string;
  rating: number;
  poster: string;
  backdrop: string;
  overview: string;
  genres: string[];
  runtimeMin: number;
  episodesCount?: number;
  seasonsCount?: number;
  releaseStatus: string;
  studio: string;
  studios?: string[];
  addedAt: string;
  keptAt?: string;
}

export class CatalogStore {
  private readonly filePath: string;
  private entries: CatalogMediaEntry[] = [];

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'catalog.json');
    this.load();
  }

  private load() {
    const saved = readJsonFile(this.filePath);
    if (Array.isArray(saved)) this.entries = saved as CatalogMediaEntry[];
  }

  private save() {
    writeJsonFile(this.filePath, this.entries);
  }

  list(): CatalogMediaEntry[] {
    return [...this.entries];
  }

  upsert(entry: Omit<CatalogMediaEntry, 'addedAt' | 'keptAt'>): CatalogMediaEntry {
    const mediaType = catalogMediaType(entry.format);
    const idx = this.entries.findIndex(
      (e) =>
        e.id === entry.id ||
        (!e.entryId &&
          !entry.entryId &&
          entry.tmdbId > 0 &&
          e.tmdbId === entry.tmdbId &&
          catalogMediaType(e.format) === mediaType)
    );
    const existing = idx >= 0 ? this.entries[idx] : undefined;
    const nowIso = new Date().toISOString();
    const record: CatalogMediaEntry = {
      ...entry,
      addedAt: existing?.addedAt || nowIso,
      keptAt: nowIso,
    };
    if (idx >= 0) {
      this.entries[idx] = record;
    } else {
      this.entries.unshift(record);
    }
    this.save();
    return record;
  }

  removeByTmdb(tmdbId: number, mediaType: CatalogMediaType): boolean {
    if (tmdbId <= 0) return false;
    const before = this.entries.length;
    this.entries = this.entries.filter(
      (e) => !(e.tmdbId === tmdbId && catalogMediaType(e.format) === mediaType)
    );
    if (this.entries.length !== before) {
      this.save();
      return true;
    }
    return false;
  }

  remove(idOrTmdb: string | number, mediaType?: CatalogMediaType): boolean {
    const target = String(idOrTmdb);
    const before = this.entries.length;
    this.entries = this.entries.filter((e) => {
      if (e.id === target) return false;
      if (
        mediaType !== undefined &&
        e.tmdbId > 0 &&
        String(e.tmdbId) === target &&
        catalogMediaType(e.format) === mediaType
      ) {
        return false;
      }
      return true;
    });
    if (this.entries.length !== before) {
      this.save();
      return true;
    }
    return false;
  }
}
