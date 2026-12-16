import path from 'node:path';
import { readJsonFile, writeJsonFile } from './jsonFile.js';

/** Persists per-item hidden subtitle track keys so admins can hide noisy embedded or external tracks. */
export class SubtitleVisibilityStore {
  private readonly filePath: string;
  private readonly hidden = new Map<string, Set<string>>();

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'hidden-subtitles.json');
    const saved = readJsonFile(this.filePath) as Record<string, unknown> | null;
    if (saved && typeof saved === 'object') {
      for (const [itemId, list] of Object.entries(saved)) {
        if (Array.isArray(list)) {
          const valid = list.filter((k): k is string => typeof k === 'string' && k.length > 0);
          if (valid.length > 0) this.hidden.set(itemId, new Set(valid));
        }
      }
    }
  }

  getHidden(itemId: string): string[] {
    return Array.from(this.hidden.get(itemId) || []);
  }

  isHidden(itemId: string, trackKey: string): boolean {
    return this.hidden.get(itemId)?.has(trackKey) ?? false;
  }

  setHidden(itemId: string, trackKey: string, hide: boolean): string[] {
    this.applyOne(itemId, trackKey, hide);
    this.save();
    return this.getHidden(itemId);
  }

  setHiddenBatch(updates: { itemId: string; trackKey: string }[], hide: boolean): void {
    if (updates.length === 0) return;
    for (const u of updates) {
      this.applyOne(u.itemId, u.trackKey, hide);
    }
    this.save();
  }

  private applyOne(itemId: string, trackKey: string, hide: boolean): void {
    let set = this.hidden.get(itemId);
    if (hide) {
      if (!set) {
        set = new Set();
        this.hidden.set(itemId, set);
      }
      set.add(trackKey);
    } else if (set) {
      set.delete(trackKey);
      if (set.size === 0) this.hidden.delete(itemId);
    }
  }

  private save(): void {
    const out: Record<string, string[]> = {};
    for (const [itemId, set] of this.hidden.entries()) {
      if (set.size > 0) out[itemId] = Array.from(set);
    }
    writeJsonFile(this.filePath, out);
  }
}

/** Stable track identifier: embedded tracks key by MKV stream index; external tracks key by filename. */
export function subtitleTrackKey(stream: {
  Index: number;
  IsExternal?: boolean;
  Path?: string;
}): string {
  if (stream.IsExternal && stream.Path) {
    const base = path.basename(stream.Path.replace(/\\/g, '/'));
    if (base) return `ext:${base.toLowerCase()}`;
  }
  return stream.IsExternal ? `ext:${stream.Index}` : `emb:${stream.Index}`;
}

/** Normalized signature for matching the same subtitle track across episodes even if stream indexes shift. */
export function subtitleTrackSignature(track: {
  label: string;
  language: string;
  codec: string;
  isExternal: boolean;
}): string {
  return [
    track.label.trim().toLowerCase(),
    track.language.trim().toLowerCase(),
    track.codec.trim().toLowerCase(),
    track.isExternal ? 'ext' : 'emb',
  ].join('|');
}
