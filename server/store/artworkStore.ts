import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { readJsonFile, writeJsonFile } from './jsonFile.js';

export type ArtworkMediaType = 'movie' | 'tv';
export type ArtworkSlot = 'Primary' | 'Backdrop';

export interface CustomArtworkFile {
  filename: string;
  contentType: string;
  bytes: number;
  updatedAt: string;
  syncedJellyfinId?: string;
}

export interface CustomArtworkEntry {
  tmdbId: number;
  mediaType: ArtworkMediaType;
  primary?: CustomArtworkFile;
  backdrop?: CustomArtworkFile;
}

const MAX_ARTWORK_BYTES = 10 * 1024 * 1024;

const EXT_BY_CONTENT_TYPE: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

function keyOf(mediaType: ArtworkMediaType, tmdbId: number): string {
  return `${mediaType}:${tmdbId}`;
}

export function normalizeArtworkContentType(raw: string): string | null {
  const base = raw.split(';')[0]?.trim().toLowerCase() || '';
  if (base === 'image/jpg') return 'image/jpeg';
  if (base === 'image/jpeg' || base === 'image/png' || base === 'image/webp') return base;
  return null;
}

export class ArtworkStore {
  private readonly indexPath: string;
  private readonly filesDir: string;
  private entries = new Map<string, CustomArtworkEntry>();

  constructor(dataDir: string) {
    this.indexPath = path.join(dataDir, 'artwork.json');
    this.filesDir = path.join(dataDir, 'artwork');
    this.load();
  }

  private load() {
    const saved = readJsonFile(this.indexPath);
    if (!Array.isArray(saved)) return;
    for (const raw of saved) {
      const entry = raw as CustomArtworkEntry;
      if (
        entry &&
        (entry.mediaType === 'movie' || entry.mediaType === 'tv') &&
        Number.isFinite(entry.tmdbId) &&
        entry.tmdbId > 0
      ) {
        this.entries.set(keyOf(entry.mediaType, entry.tmdbId), entry);
      }
    }
  }

  private save() {
    writeJsonFile(this.indexPath, Array.from(this.entries.values()));
  }

  private unlinkSafe(filename?: string) {
    if (!filename) return;
    try {
      const fullPath = path.join(this.filesDir, path.basename(filename));
      if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
    } catch {
      // Ignore cleanup errors for missing files
    }
  }

  get(mediaType: ArtworkMediaType, tmdbId: number): CustomArtworkEntry | null {
    if (!Number.isFinite(tmdbId) || tmdbId <= 0) return null;
    return this.entries.get(keyOf(mediaType, tmdbId)) ?? null;
  }

  saveBuffer(
    mediaType: ArtworkMediaType,
    tmdbId: number,
    slot: ArtworkSlot,
    buffer: Buffer,
    rawContentType: string
  ): CustomArtworkEntry {
    if (!Number.isFinite(tmdbId) || tmdbId <= 0) {
      throw new Error('Valid tmdbId required');
    }
    const contentType = normalizeArtworkContentType(rawContentType);
    if (!contentType) {
      throw new Error('Expected a PNG, JPEG, or WebP image');
    }
    if (buffer.length === 0) {
      throw new Error('Image file is empty');
    }
    if (buffer.length > MAX_ARTWORK_BYTES) {
      throw new Error('Image exceeds maximum allowed size');
    }

    fs.mkdirSync(this.filesDir, { recursive: true });
    const ext = EXT_BY_CONTENT_TYPE[contentType];
    const slotKey = slot === 'Backdrop' ? 'backdrop' : 'primary';
    const filename = `${mediaType}-${tmdbId}-${slotKey}.${ext}`;
    const fullPath = path.join(this.filesDir, filename);

    const tempPath = path.join(
      this.filesDir,
      `${filename}.${process.pid}.${crypto.randomUUID().slice(0, 8)}.tmp`
    );
    fs.writeFileSync(tempPath, buffer, { flush: true });
    try {
      fs.renameSync(tempPath, fullPath);
    } finally {
      try {
        if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
      } catch {
        // Ignore cleanup errors for temporary file
      }
    }

    const k = keyOf(mediaType, tmdbId);
    const existing = this.entries.get(k) ?? { tmdbId, mediaType };
    const previousFile = existing[slotKey]?.filename;
    if (previousFile && previousFile !== filename) {
      this.unlinkSafe(previousFile);
    }

    // Omit syncedJellyfinId so newly saved artwork is pushed to Jellyfin on next sync
    const updated: CustomArtworkEntry = {
      ...existing,
      [slotKey]: {
        filename,
        contentType,
        bytes: buffer.length,
        updatedAt: new Date().toISOString(),
      },
    };
    this.entries.set(k, updated);
    this.save();
    return updated;
  }

  markSynced(
    mediaType: ArtworkMediaType,
    tmdbId: number,
    slot: ArtworkSlot,
    jellyfinId: string
  ): boolean {
    if (!Number.isFinite(tmdbId) || tmdbId <= 0 || !jellyfinId) return false;
    const k = keyOf(mediaType, tmdbId);
    const existing = this.entries.get(k);
    const slotKey = slot === 'Backdrop' ? 'backdrop' : 'primary';
    const file = existing?.[slotKey];
    if (!existing || !file) return false;
    if (file.syncedJellyfinId === jellyfinId) return true;
    const updated: CustomArtworkEntry = {
      ...existing,
      [slotKey]: {
        ...file,
        syncedJellyfinId: jellyfinId,
      },
    };
    this.entries.set(k, updated);
    this.save();
    return true;
  }

  readFile(
    mediaType: ArtworkMediaType,
    tmdbId: number,
    slot: ArtworkSlot
  ): {
    filePath: string;
    contentType: string;
    bytes: number;
    updatedAt: string;
    syncedJellyfinId?: string;
  } | null {
    const entry = this.get(mediaType, tmdbId);
    const file = slot === 'Backdrop' ? entry?.backdrop : entry?.primary;
    if (!file) return null;
    const filePath = path.join(this.filesDir, path.basename(file.filename));
    if (!fs.existsSync(filePath)) return null;
    return {
      filePath,
      contentType: file.contentType,
      bytes: file.bytes,
      updatedAt: file.updatedAt,
      syncedJellyfinId: file.syncedJellyfinId,
    };
  }

  getUrls(
    mediaType: ArtworkMediaType,
    tmdbId: number
  ): { poster?: string; backdrop?: string; artworkBytes: number } {
    const entry = this.get(mediaType, tmdbId);
    if (!entry) return { artworkBytes: 0 };

    let poster: string | undefined;
    let backdrop: string | undefined;
    let artworkBytes = 0;

    if (entry.primary) {
      const p = path.join(this.filesDir, path.basename(entry.primary.filename));
      if (fs.existsSync(p)) {
        poster = `/api/library/custom-artwork/${mediaType}/${tmdbId}/Primary?v=${encodeURIComponent(entry.primary.updatedAt)}`;
        artworkBytes += entry.primary.bytes;
      }
    }

    if (entry.backdrop) {
      const b = path.join(this.filesDir, path.basename(entry.backdrop.filename));
      if (fs.existsSync(b)) {
        backdrop = `/api/library/custom-artwork/${mediaType}/${tmdbId}/Backdrop?v=${encodeURIComponent(entry.backdrop.updatedAt)}`;
        artworkBytes += entry.backdrop.bytes;
      }
    }

    return { poster, backdrop, artworkBytes };
  }

  remove(mediaType: ArtworkMediaType, tmdbId: number): boolean {
    const k = keyOf(mediaType, tmdbId);
    const existing = this.entries.get(k);
    if (!existing) return false;
    this.unlinkSafe(existing.primary?.filename);
    this.unlinkSafe(existing.backdrop?.filename);
    this.entries.delete(k);
    this.save();
    return true;
  }
}
