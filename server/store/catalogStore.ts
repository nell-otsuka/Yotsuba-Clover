import path from 'node:path';
import { CategoryTab } from '../types.js';
import { readJsonFile, writeJsonFile } from './jsonFile.js';

export interface CatalogMediaEntry {
  id: string;
  tmdbId: number;
  category: CategoryTab;
  format: 'anime-series' | 'anime-movie' | 'movie' | 'tv';
  title: string;
  year: string;
  releaseDate?: string;
  rating: number;
  poster: string;
  backdrop: string;
  overview: string;
  genres: string[];
  runtimeMin: number;
  runtimeVerified?: boolean;
  metadataVerified?: boolean;
  episodesCount?: number;
  seasonsCount?: number;
  releaseStatus: string;
  studio: string;
  studios?: string[];
  addedAt: string;
}

export interface CatalogMetadataPatch {
  runtimeMin?: number;
  releaseDate?: string;
  releaseStatus?: string;
  studio?: string;
  studios?: string[];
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

  upsert(entry: Omit<CatalogMediaEntry, 'addedAt'>): CatalogMediaEntry {
    const record: CatalogMediaEntry = {
      ...entry,
      addedAt: new Date().toISOString(),
    };
    const idx = this.entries.findIndex(
      (e) => e.id === record.id || (e.tmdbId > 0 && e.tmdbId === record.tmdbId && e.category === record.category)
    );
    if (idx >= 0) {
      this.entries[idx] = record;
    } else {
      this.entries.unshift(record);
    }
    this.save();
    return record;
  }

  updateRuntime(tmdbId: number, mediaType: 'movie' | 'tv', runtimeMin: number): boolean {
    return this.updateMetadata(tmdbId, mediaType, { runtimeMin });
  }

  updateMetadata(tmdbId: number, mediaType: 'movie' | 'tv', patch: CatalogMetadataPatch): boolean {
    let changed = false;
    for (const entry of this.entries) {
      const isMovie = entry.format === 'movie' || entry.format === 'anime-movie';
      if (entry.tmdbId === tmdbId && (isMovie ? 'movie' : 'tv') === mediaType) {
        if (patch.runtimeMin !== undefined) {
          if (entry.runtimeMin !== patch.runtimeMin || !entry.runtimeVerified) {
            entry.runtimeMin = patch.runtimeMin;
            entry.runtimeVerified = true;
            changed = true;
          }
        }
        if (patch.releaseDate && entry.releaseDate !== patch.releaseDate) {
          entry.releaseDate = patch.releaseDate;
          if (!entry.year) entry.year = patch.releaseDate.slice(0, 4);
          changed = true;
        }
        if (patch.releaseStatus && entry.releaseStatus !== patch.releaseStatus) {
          entry.releaseStatus = patch.releaseStatus;
          changed = true;
        }
        if (patch.studio && entry.studio !== patch.studio) {
          entry.studio = patch.studio;
          changed = true;
        }
        if (
          patch.studios &&
          patch.studios.length > 0 &&
          JSON.stringify(entry.studios || []) !== JSON.stringify(patch.studios)
        ) {
          entry.studios = patch.studios;
          changed = true;
        }
        if (
          !entry.metadataVerified &&
          (patch.releaseDate !== undefined ||
            patch.releaseStatus !== undefined ||
            patch.studio !== undefined)
        ) {
          entry.metadataVerified = true;
          changed = true;
        }
      }
    }
    if (changed) this.save();
    return changed;
  }

  remove(idOrTmdb: string | number): boolean {
    const before = this.entries.length;
    this.entries = this.entries.filter(
      (e) => e.id !== String(idOrTmdb) && String(e.tmdbId) !== String(idOrTmdb)
    );
    if (this.entries.length !== before) {
      this.save();
      return true;
    }
    return false;
  }
}
