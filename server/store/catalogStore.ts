import path from 'node:path';
import { CategoryTab } from '../types.js';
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

export const METADATA_SHORT_TTL_MS = 24 * 60 * 60 * 1000;
export const METADATA_LONG_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function isCatalogMetadataStale(
  entry: Pick<CatalogMediaEntry, 'tmdbId' | 'releaseStatus' | 'runtimeMin' | 'metadataRefreshedAt'>,
  nowMs = Date.now()
): boolean {
  if (entry.tmdbId <= 0) return false;
  if (!entry.metadataRefreshedAt) return true;
  const refreshedMs = Date.parse(entry.metadataRefreshedAt);
  if (!Number.isFinite(refreshedMs)) return true;
  const status = (entry.releaseStatus || '').trim().toLowerCase();
  const ttl =
    status === 'upcoming' || status === 'releasing' || entry.runtimeMin === 0
      ? METADATA_SHORT_TTL_MS
      : METADATA_LONG_TTL_MS;
  return nowMs - refreshedMs >= ttl;
}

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
  metadataRefreshedAt?: string;
  episodesCount?: number;
  seasonsCount?: number;
  releaseStatus: string;
  studio: string;
  studios?: string[];
  addedAt: string;
  keptAt?: string;
}

export interface CatalogMetadataPatch {
  runtimeMin?: number;
  releaseDate?: string;
  releaseStatus?: string;
  studio?: string;
  studios?: string[];
  metadataRefreshedAt?: string;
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
        (entry.tmdbId > 0 && e.tmdbId === entry.tmdbId && catalogMediaType(e.format) === mediaType)
    );
    const existing = idx >= 0 ? this.entries[idx] : undefined;
    const nowIso = new Date().toISOString();
    const record: CatalogMediaEntry = {
      ...entry,
      metadataRefreshedAt: entry.metadataRefreshedAt ?? existing?.metadataRefreshedAt,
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

  updateMetadata(tmdbId: number, mediaType: CatalogMediaType, patch: CatalogMetadataPatch): boolean {
    let changed = false;
    for (const entry of this.entries) {
      if (entry.tmdbId === tmdbId && catalogMediaType(entry.format) === mediaType) {
        if (patch.runtimeMin !== undefined && entry.runtimeMin !== patch.runtimeMin) {
          entry.runtimeMin = patch.runtimeMin;
          changed = true;
        }
        if (patch.releaseDate) {
          const nextYear = patch.releaseDate.slice(0, 4);
          if (entry.releaseDate !== patch.releaseDate) {
            entry.releaseDate = patch.releaseDate;
            changed = true;
          }
          if (nextYear && entry.year !== nextYear) {
            entry.year = nextYear;
            changed = true;
          }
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
          patch.metadataRefreshedAt &&
          entry.metadataRefreshedAt !== patch.metadataRefreshedAt
        ) {
          entry.metadataRefreshedAt = patch.metadataRefreshedAt;
          changed = true;
        }
      }
    }
    if (changed) this.save();
    return changed;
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
