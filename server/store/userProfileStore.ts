import path from 'node:path';
import type {
  ChatPopupModes,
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

/** The oldest are forgotten first. */
const MAX_LEFT_TITLES = 500;

const SUBTITLE_SIZES: SubtitleSize[] = ['small', 'normal', 'large', 'xlarge'];
const DEFAULT_CHAT_COLOR = '#e4e4e7';
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
const DEFAULT_CHAT_SOUND_VOLUME = 60;
const DEFAULT_POPUP_LIMIT = 3;
const MIN_POPUP_LIMIT = 1;
const MAX_POPUP_LIMIT = 10;
const MAX_ROOM_NAME_LEN = 128;

const DEFAULT_CHAT_POPUP_MODES: ChatPopupModes = {
  fullscreen: true,
  cinema: true,
  normal: false,
  maxMessages: DEFAULT_POPUP_LIMIT,
};

function normalizeChatPopupModes(raw: unknown): ChatPopupModes {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_CHAT_POPUP_MODES };
  }
  const obj = raw as Record<string, unknown>;
  const rawMax = typeof obj.maxMessages === 'number' ? Math.round(obj.maxMessages) : Number.NaN;
  const maxMessages = Number.isFinite(rawMax)
    ? Math.min(MAX_POPUP_LIMIT, Math.max(MIN_POPUP_LIMIT, rawMax))
    : DEFAULT_POPUP_LIMIT;
  return {
    fullscreen: typeof obj.fullscreen === 'boolean' ? obj.fullscreen : DEFAULT_CHAT_POPUP_MODES.fullscreen,
    cinema: typeof obj.cinema === 'boolean' ? obj.cinema : DEFAULT_CHAT_POPUP_MODES.cinema,
    normal: typeof obj.normal === 'boolean' ? obj.normal : DEFAULT_CHAT_POPUP_MODES.normal,
    maxMessages,
  };
}

function normalizeChatSoundVolume(raw: unknown): number {
  const n = typeof raw === 'number' ? Math.round(raw) : Number.NaN;
  if (!Number.isFinite(n)) return DEFAULT_CHAT_SOUND_VOLUME;
  return Math.min(100, Math.max(0, n));
}

function normalizeRoomName(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_ROOM_NAME_LEN) return undefined;
  return trimmed;
}

interface ProfileDefaults {
  syncplayServer: string;
  /** Blank while this server does not use AniList. */
  anilistClientId?: string;
}

function cleanLegacyPrefs(
  raw: Partial<UserProfilePrefs> & Record<string, unknown>
): Partial<UserProfilePrefs> {
  const cleaned: Partial<UserProfilePrefs> & Record<string, unknown> = { ...raw };
  delete cleaned.defaultTab;
  delete cleaned.anilistThresholdPct;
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
  private readonly avatarUrls = new Map<string, string | undefined>();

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
      preferredSubs: 'on',
      subtitleSize: 'normal',
      subtitleHonorifics: true,
      subtitleSoundDescriptions: true,
      autoPlay: true,
      autoSkipSegments: true,
      skipRecaps: false,
      autoNext: true,
      seekThumbnails: true,
      syncplayEnabled: true,
      syncplayServer: this.defaults.syncplayServer,
      syncplayAutoReady: true,
      chatColor: DEFAULT_CHAT_COLOR,
      chatPopupModes: { ...DEFAULT_CHAT_POPUP_MODES },
      chatSound: true,
      chatSoundVolume: DEFAULT_CHAT_SOUND_VOLUME,
      anilistConnected: false,
      anilistAutoSync: true,
      anilistHistory: false,
    };
    const merged = { ...base, ...existing };
    merged.syncplayServer ||= this.defaults.syncplayServer;
    if (merged.preferredSubs !== 'off') {
      merged.preferredSubs = 'on';
    }
    if (!SUBTITLE_SIZES.includes(merged.subtitleSize)) merged.subtitleSize = 'normal';
    merged.subtitleHonorifics = merged.subtitleHonorifics !== false;
    merged.subtitleSoundDescriptions = merged.subtitleSoundDescriptions !== false;
    merged.skipRecaps = merged.skipRecaps === true;
    if (typeof merged.chatColor !== 'string' || !HEX_COLOR_RE.test(merged.chatColor)) {
      merged.chatColor = DEFAULT_CHAT_COLOR;
    }
    merged.chatPopupModes = normalizeChatPopupModes(merged.chatPopupModes);
    merged.chatSound = merged.chatSound !== false;
    merged.chatSoundVolume = normalizeChatSoundVolume(merged.chatSoundVolume);
    merged.lastSyncplayRoom = normalizeRoomName(merged.lastSyncplayRoom);
    if (this.defaults.anilistClientId === '') {
      // Off for everyone. The connections are kept for when it comes back
      merged.anilistConnected = false;
      merged.anilistToken = undefined;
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

  /** Everyone something is saved for. */
  listUserIds(): string[] {
    return [...this.cache.keys()];
  }

  getAniListMatches(userId: string): Record<string, SavedAniListMatch> {
    return { ...(this.getPrefs(userId).anilistMatches || {}) };
  }

  setAniListMatch(userId: string, key: string, match: SavedAniListMatch) {
    this.setAniListMatches(userId, { [key]: match });
  }

  setAniListMatches(userId: string, added: Record<string, SavedAniListMatch>) {
    const matches = { ...this.getAniListMatches(userId), ...added };
    if (Object.keys(matches).length > MAX_ANILIST_MATCHES) {
      throw new Error('Too many saved AniList matches');
    }
    this.updatePrefs(userId, { anilistMatches: matches });
  }

  removeAniListMatch(userId: string, key: string) {
    const matches = this.getAniListMatches(userId);
    if (!(key in matches)) return;
    delete matches[key];
    this.updatePrefs(userId, { anilistMatches: matches });
  }

  /** When titles were taken out of Continue Watching, by their id in Jellyfin. */
  getLeftTitles(userId: string): Record<string, string> {
    return this.getPrefs(userId).leftTitles ?? {};
  }

  /** Takes a title out of Continue Watching until it is played again. */
  leaveTitle(userId: string, itemId: string) {
    const { [itemId]: _, ...others } = this.getLeftTitles(userId);
    const kept = Object.entries(others)
      .sort(([, a], [, b]) => b.localeCompare(a))
      .slice(0, MAX_LEFT_TITLES - 1);
    this.updatePrefs(userId, {
      leftTitles: { [itemId]: new Date().toISOString(), ...Object.fromEntries(kept) },
    });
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

  getAvatarUrl(userId: string): string | undefined {
    return this.avatarUrls.get(normalizeUserId(userId));
  }

  deletePrefs(userId: string) {
    const key = normalizeUserId(userId);
    this.avatarUrls.delete(key);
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
    this.avatarUrls.set(normalizeUserId(jfUser.Id), avatarUrl);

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
      subtitleSoundDescriptions: prefs.subtitleSoundDescriptions,
      autoPlay: prefs.autoPlay,
      autoSkipSegments: prefs.autoSkipSegments,
      skipRecaps: prefs.skipRecaps,
      autoNext: prefs.autoNext,
      seekThumbnails: prefs.seekThumbnails,
      syncplayEnabled: Boolean(this.defaults.syncplayServer) && prefs.syncplayEnabled,
      syncplayServer: prefs.syncplayServer,
      syncplayAutoReady: prefs.syncplayAutoReady,
      chatColor: prefs.chatColor,
      chatPopupModes: prefs.chatPopupModes,
      chatSound: prefs.chatSound,
      chatSoundVolume: prefs.chatSoundVolume,
      lastSyncplayRoom: prefs.lastSyncplayRoom,
      savedSyncplayRooms: prefs.savedSyncplayRooms,
      anilistConnected: prefs.anilistConnected,
      anilistUsername: prefs.anilistUsername,
      anilistAutoSync: prefs.anilistAutoSync,
      anilistHistory: prefs.anilistHistory,
    };
  }
}
