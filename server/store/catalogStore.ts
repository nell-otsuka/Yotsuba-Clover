import fs from 'node:fs';
import path from 'node:path';
import { CategoryTab } from '../types.js';

export interface CatalogMediaEntry {
  id: string;
  tmdbId: number;
  category: CategoryTab;
  format: 'anime-series' | 'anime-movie' | 'movie' | 'tv';
  title: string;
  year: string;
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
  addedAt: string;
}

export class CatalogStore {
  private readonly filePath: string;
  private entries: CatalogMediaEntry[] = [];

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'catalog.json');
    this.load();
  }

  private load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        if (Array.isArray(parsed)) {
          this.entries = parsed as CatalogMediaEntry[];
        }
      }
    } catch {
      this.entries = [];
    }
  }

  private save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(this.entries, null, 2), 'utf8');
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
