import path from 'node:path';
import {
  HydratedUser,
  JellyfinUserDto,
  SavedAniListMatch,
  SubtitleSize,
  UserProfilePrefs,
  UserRole,
} from '../types.js';
import { normalizeUserId } from '../utils/userId.js';
import { readJsonFile, writeJsonFile } from './jsonFile.js';

/** Enough for any library, and a bound on what one account can store. */
const MAX_ANILIST_MATCHES = 5000;

const SUBTITLE_SIZES: SubtitleSize[] = ['small', 'normal', 'large', 'xlarge'];
const DEFAULT_CHAT_COLOR = '#e4e4e7';
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

interface ProfileDefaults {
  syncplayServer: string;
}

function cleanLegacyPrefs(
  raw: Partial<UserProfilePrefs> & Record<string, unknown>
): Partial<UserProfilePrefs> {
  const cleaned: Partial<UserProfilePrefs> & Record<string, unknown> = { ...raw };
  delete cleaned.defaultTab;
  // The setting used to be called autoSkipIntro; keep each user's choice
  if (typeof cleaned.autoSkipIntro === 'boolean' && cleaned.autoSkipSegments === undefined) {
    cleaned.autoSkipSegments = cleaned.autoSkipIntro;
  }
  delete cleaned.autoSkipIntro;
  return cleaned as Partial<UserProfilePrefs>;
}

export class UserProfileStore {
  private readonly filePath: string;
  private readonly defaults: ProfileDefaults;
  private readonly cache = new Map<string, Partial<UserProfilePrefs>>();

  constructor(dataDir: string, defaults: ProfileDefaults) {
    this.filePath = path.join(dataDir, 'users.json');
    this.defaults = defaults;
    this.load();
  }

  private load() {
    const saved = readJsonFile(this.filePath);
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return;
    for (const [rawId, prefs] of Object.entries(saved as Record<string, unknown>)) {
      if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) continue;
      const key = normalizeUserId(rawId);
      const prev = this.cache.get(key);
      this.cache.set(key, { ...prev, ...(prefs as Partial<UserProfilePrefs>) });
    }
  }

  private save() {
    writeJsonFile(this.filePath, Object.fromEntries(this.cache));
  }

  getPrefs(userId: string): UserProfilePrefs {
    const key = normalizeUserId(userId);
    const raw = this.cache.get(key) as (Partial<UserProfilePrefs> & Record<string, unknown>) | undefined;
    const existing = raw ? cleanLegacyPrefs(raw) : undefined;
    const base: UserProfilePrefs = {
      accent: 'white',
      detailBackdrop: true,
      defaultPlayer: 'web',
      preferredSubs: 'always-en',
      subtitleSize: 'normal',
      subtitleHonorifics: true,
      autoPlay: true,
      autoSkipSegments: true,
      autoNext: true,
      seekThumbnails: true,
      syncplayEnabled: true,
      syncplayServer: this.defaults.syncplayServer,
      syncplayAutoReady: true,
      chatColor: DEFAULT_CHAT_COLOR,
      anilistConnected: false,
      anilistAutoSync: true,
      anilistThresholdPct: 85,
    };
    const merged = { ...base, ...existing };
    if (merged.preferredSubs !== 'off') {
      merged.preferredSubs = 'always-en';
    }
    if (!SUBTITLE_SIZES.includes(merged.subtitleSize)) merged.subtitleSize = 'normal';
    merged.subtitleHonorifics = merged.subtitleHonorifics !== false;
    if (typeof merged.chatColor !== 'string' || !HEX_COLOR_RE.test(merged.chatColor)) {
      merged.chatColor = DEFAULT_CHAT_COLOR;
    }
    return merged;
  }

  updatePrefs(userId: string, patch: Partial<UserProfilePrefs>): UserProfilePrefs {
    const key = normalizeUserId(userId);
    const raw = this.cache.get(key) as (Partial<UserProfilePrefs> & Record<string, unknown>) | undefined;
    const next: Record<string, unknown> = raw ? { ...cleanLegacyPrefs(raw) } : {};
    for (const [field, value] of Object.entries(patch)) {
      if (value === undefined) {
        delete next[field];
      } else {
        next[field] = value;
      }
    }
    this.cache.set(key, next as Partial<UserProfilePrefs>);
    this.save();
    return this.getPrefs(key);
  }

  getAniListMatches(userId: string): Record<string, SavedAniListMatch> {
    return { ...(this.getPrefs(userId).anilistMatches || {}) };
  }

  setAniListMatch(userId: string, key: string, match: SavedAniListMatch) {
    const matches = this.getAniListMatches(userId);
    if (!(key in matches) && Object.keys(matches).length >= MAX_ANILIST_MATCHES) {
      throw new Error('Too many saved AniList matches');
    }
    matches[key] = match;
    this.updatePrefs(userId, { anilistMatches: matches });
  }

  removeAniListMatch(userId: string, key: string) {
    const matches = this.getAniListMatches(userId);
    if (!(key in matches)) return;
    delete matches[key];
    this.updatePrefs(userId, { anilistMatches: matches });
  }

  getRole(userId: string, isAdmin: boolean): UserRole {
    if (isAdmin) return 'admin';
    return this.cache.get(normalizeUserId(userId))?.role === 'moderator' ? 'moderator' : 'member';
  }

  setRole(userId: string, role: Exclude<UserRole, 'admin'>) {
    const key = normalizeUserId(userId);
    this.cache.set(key, { ...this.cache.get(key), role });
    this.save();
  }

  deletePrefs(userId: string) {
    const key = normalizeUserId(userId);
    if (this.cache.delete(key)) {
      this.save();
    }
  }

  hydrate(jfUser: JellyfinUserDto): HydratedUser {
    const isAdmin = Boolean(jfUser.Policy?.IsAdministrator);
    const prefs = this.getPrefs(jfUser.Id);
    const avatarUrl = jfUser.PrimaryImageTag
      ? `/api/users/avatar/${encodeURIComponent(jfUser.Id)}?tag=${encodeURIComponent(jfUser.PrimaryImageTag)}`
      : undefined;

    return {
      id: jfUser.Id,
      username: jfUser.Name,
      displayName: prefs.displayName?.trim() || jfUser.Name,
      role: this.getRole(jfUser.Id, isAdmin),
      avatarUrl,
      accent: prefs.accent,
      detailBackdrop: prefs.detailBackdrop,
      defaultPlayer: prefs.defaultPlayer,
      preferredSubs: prefs.preferredSubs,
      subtitleSize: prefs.subtitleSize,
      subtitleHonorifics: prefs.subtitleHonorifics,
      autoPlay: prefs.autoPlay,
      autoSkipSegments: prefs.autoSkipSegments,
      autoNext: prefs.autoNext,
      seekThumbnails: prefs.seekThumbnails,
      syncplayEnabled: prefs.syncplayEnabled,
      syncplayServer: prefs.syncplayServer,
      syncplayAutoReady: prefs.syncplayAutoReady,
      chatColor: prefs.chatColor,
      anilistConnected: prefs.anilistConnected,
      anilistUsername: prefs.anilistUsername,
      anilistAutoSync: prefs.anilistAutoSync,
      anilistThresholdPct: prefs.anilistThresholdPct,
      autoApproveRequests: isAdmin,
      allowedCategories: ['anime', 'movies', 'tv'],
    };
  }
}
