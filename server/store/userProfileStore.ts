import fs from 'node:fs';
import path from 'node:path';
import { HydratedUser, JellyfinUserDto, UserProfilePrefs, UserRole } from '../types.js';

interface ProfileDefaults {
  syncplayServer: string;
  syncplayRoom: string;
  defaultMpvPath: string;
  defaultSyncplayPath: string;
}

/** Player paths are run on the server machine, so only Admins may have them. */
function withoutPlayerPaths(prefs: Partial<UserProfilePrefs> = {}): Partial<UserProfilePrefs> {
  const rest = { ...prefs };
  delete rest.mpvPath;
  delete rest.syncplayPath;
  return rest;
}

export class UserProfileStore {
  private readonly filePath: string;
  private readonly defaults: ProfileDefaults;
  private cache: Record<string, Partial<UserProfilePrefs>> = {};

  constructor(dataDir: string, defaults: ProfileDefaults) {
    this.filePath = path.join(dataDir, 'users.json');
    this.defaults = defaults;
    this.load();
  }

  private load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        if (parsed && typeof parsed === 'object') {
          this.cache = parsed as Record<string, Partial<UserProfilePrefs>>;
        }
      }
    } catch {
      this.cache = {};
    }
  }

  private save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(this.cache, null, 2), 'utf8');
  }

  getPrefs(userId: string, isAdmin: boolean): UserProfilePrefs {
    const stored = this.cache[userId];
    const existing = isAdmin ? stored : withoutPlayerPaths(stored);
    const base: UserProfilePrefs = {
      accent: 'white',
      detailBackdrop: true,
      defaultTab: 'anime',
      defaultPlayer: 'web',
      preferredSubs: 'always-en',
      autoPlay: true,
      autoSkipIntro: true,
      autoNext: true,
      seekThumbnails: true,
      syncplayEnabled: true,
      syncplayServer: this.defaults.syncplayServer,
      syncplayRoom: this.defaults.syncplayRoom,
      syncplayAutoReady: true,
      mpvPath: isAdmin ? this.defaults.defaultMpvPath : '',
      syncplayPath: isAdmin ? this.defaults.defaultSyncplayPath : '',
      anilistConnected: false,
      anilistAutoSync: true,
      anilistThresholdPct: 85,
    };
    const merged = { ...base, ...existing };
    if (merged.preferredSubs !== 'off') {
      merged.preferredSubs = 'always-en';
    }
    return merged;
  }

  updatePrefs(
    userId: string,
    isAdmin: boolean,
    patch: Partial<UserProfilePrefs>
  ): UserProfilePrefs {
    const merged = { ...this.getPrefs(userId, isAdmin), ...patch };
    this.cache[userId] = isAdmin ? merged : withoutPlayerPaths(merged);
    this.save();
    return this.getPrefs(userId, isAdmin);
  }

  getRole(userId: string, isAdmin: boolean): UserRole {
    if (isAdmin) return 'admin';
    return this.cache[userId]?.role === 'moderator' ? 'moderator' : 'member';
  }

  /** Drops saved player paths so a newly promoted Admin starts from the server defaults. */
  setRole(userId: string, role: Exclude<UserRole, 'admin'>) {
    this.cache[userId] = { ...withoutPlayerPaths(this.cache[userId]), role };
    this.save();
  }

  deletePrefs(userId: string) {
    if (userId in this.cache) {
      delete this.cache[userId];
      this.save();
    }
  }

  hydrate(jfUser: JellyfinUserDto): HydratedUser {
    const isAdmin = Boolean(jfUser.Policy?.IsAdministrator);
    const prefs = this.getPrefs(jfUser.Id, isAdmin);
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
      defaultTab: prefs.defaultTab,
      defaultPlayer: prefs.defaultPlayer,
      preferredSubs: prefs.preferredSubs,
      autoPlay: prefs.autoPlay,
      autoSkipIntro: prefs.autoSkipIntro,
      autoNext: prefs.autoNext,
      seekThumbnails: prefs.seekThumbnails,
      syncplayEnabled: prefs.syncplayEnabled,
      syncplayServer: prefs.syncplayServer,
      syncplayRoom: prefs.syncplayRoom,
      syncplayAutoReady: prefs.syncplayAutoReady,
      mpvPath: prefs.mpvPath,
      syncplayPath: prefs.syncplayPath,
      anilistConnected: prefs.anilistConnected,
      anilistUsername: prefs.anilistUsername,
      anilistAutoSync: prefs.anilistAutoSync,
      anilistThresholdPct: prefs.anilistThresholdPct,
      autoApproveRequests: isAdmin,
      allowedCategories: ['anime', 'movies', 'tv'],
    };
  }
}
