import path from 'node:path';
import { ISO_LANG_CANONICAL, normalizeSubtitleLanguage } from '../utils/languages.js';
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

  removeItems(itemIds: string[]): number {
    let removed = 0;
    for (const itemId of itemIds) {
      if (!itemId) continue;
      if (this.hidden.delete(itemId)) {
        removed += 1;
      }
    }
    if (removed > 0) this.save();
    return removed;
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

/** The key of a subtitle file: its name, so it stays the same wherever the folder is mounted. */
export function externalTrackKey(filePath: string): string {
  return `ext:${path.posix.basename(filePath.replace(/\\/g, '/')).toLowerCase()}`;
}

/** Stable track identifier: embedded tracks key by MKV stream index; external tracks key by filename. */
export function subtitleTrackKey(stream: {
  Index: number;
  IsExternal?: boolean;
  Path?: string;
}): string {
  if (stream.IsExternal && stream.Path) return externalTrackKey(stream.Path);
  return stream.IsExternal ? `ext:${stream.Index}` : `emb:${stream.Index}`;
}

const CODEC_CANONICAL: Record<string, string> = {
  subrip: 'srt',
  webvtt: 'vtt',
};

const METADATA_SEGMENTS = new Set([
  'default',
  'defaut',
  'par defaut',
  'standard',
  'forced',
  'force',
  'forcee',
  'forzado',
  'forcada',
  'hi',
  'sdh',
  'cc',
  'hearing impaired',
  'malentendant',
  'malentendants',
  'external',
  'externe',
  'ass',
  'ssa',
  'srt',
  'subrip',
  'vtt',
  'webvtt',
  'pgs',
  'pgssub',
  'hdmv_pgs_subtitle',
  'dvdsub',
  'dvd_subtitle',
  'dvbsub',
  'sub',
  'idx',
  'mov_text',
  'tx3g',
]);

const LANGUAGE_NAME_TOKENS = new Set([
  'arabic',
  'bulgarian',
  'catalan',
  'chinese',
  'croatian',
  'czech',
  'danish',
  'deutsch',
  'dutch',
  'english',
  'espanol',
  'finnish',
  'francais',
  'french',
  'german',
  'greek',
  'hebrew',
  'hindi',
  'hungarian',
  'indonesian',
  'italian',
  'italiano',
  'japanese',
  'korean',
  'malay',
  'norwegian',
  'persian',
  'polish',
  'portugues',
  'portuguese',
  'romanian',
  'russian',
  'serbian',
  'slovak',
  'spanish',
  'swedish',
  'tagalog',
  'thai',
  'turkish',
  'ukrainian',
  'undefined',
  'unknown',
  'und',
  'vietnamese',
]);

const TRAILING_TAG_RE =
  /\s*[([]\s*(?:default|defaut|par\s+defaut|forced|force|forcee|hi|sdh|cc|hearing\s+impaired|malentendants?|external|externe)\s*[)\]]$/i;

function foldDiacritics(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/** Normalizes common subtitle codec aliases so container and sidecar tracks match. */
export function normalizeSubtitleCodec(codec: string): string {
  const raw = codec.trim().toLowerCase();
  return CODEC_CANONICAL[raw] || raw;
}

function stripTrailingMetadataTags(segment: string): string {
  let out = segment.trim();
  while (out.length > 0) {
    const folded = foldDiacritics(out);
    const match = TRAILING_TAG_RE.exec(folded);
    if (!match) break;
    out = out.slice(0, out.length - match[0].length).trim();
  }
  return out;
}

function isMetadataSegment(segment: string): boolean {
  const folded = foldDiacritics(segment).trim().toLowerCase();
  return METADATA_SEGMENTS.has(folded);
}

function isLanguageSegment(segment: string, rawLang: string, normLang: string): boolean {
  const folded = foldDiacritics(segment).trim().toLowerCase();
  if (!folded) return true;
  if (folded in ISO_LANG_CANONICAL) return true;
  if (LANGUAGE_NAME_TOKENS.has(folded)) return true;
  const normalizedToken = folded.replace(/_/g, '-');
  if (rawLang && normalizedToken === rawLang) return true;
  if (normLang && normalizeSubtitleLanguage(normalizedToken) === normLang) return true;
  return false;
}

/** Strips variable Jellyfin display suffixes (default, localized default, codec, forced/HI, trailing language). */
export function cleanSubtitleTitle(label: string, language = ''): string {
  const rawLang = language.trim().toLowerCase().replace(/_/g, '-');
  const normLang = rawLang ? normalizeSubtitleLanguage(rawLang) : '';
  const cleaned = label
    .trim()
    .split(/\s+-\s+/)
    .map((part) => stripTrailingMetadataTags(part))
    .filter((part) => part.length > 0 && !isMetadataSegment(part));

  while (cleaned.length > 0 && isLanguageSegment(cleaned[cleaned.length - 1], rawLang, normLang)) {
    cleaned.pop();
  }

  return cleaned
    .join(' - ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Structural fingerprint for matching the same subtitle track across episodes even when indexes or display suffixes shift. */
export function subtitleTrackSignature(track: {
  label: string;
  language: string;
  codec: string;
  isExternal: boolean;
  forced?: boolean;
  hi?: boolean;
}): string {
  return [
    cleanSubtitleTitle(track.label, track.language),
    normalizeSubtitleLanguage(track.language),
    normalizeSubtitleCodec(track.codec),
    track.isExternal ? 'ext' : 'emb',
    track.forced ? 'forced' : '',
    track.hi ? 'hi' : '',
  ].join('|');
}
