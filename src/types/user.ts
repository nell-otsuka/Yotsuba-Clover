import type { SavedRoom } from './watchParty';

export type CategoryTab = 'anime' | 'movies' | 'tv';

export type SubtitleSize = 'small' | 'normal' | 'large' | 'xlarge';

export type UserRole = 'admin' | 'moderator' | 'member';

export type UtilityTab = 'discover' | 'downloads' | 'schedule' | 'system' | 'settings';

/** A page of the app, or the id of a collection. */
export type NavTab = UtilityTab | (string & {});

export type AccentId =
  | 'white'
  | 'sakura'
  | 'ice'
  | 'emerald'
  | 'amber'
  | 'crimson'
  | 'violet';

export interface ChatPopupModes {
  fullscreen: boolean;
  cinema: boolean;
  normal: boolean;
  maxMessages: number;
}

export interface UserAccount {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  avatarUrl?: string;
  accent: AccentId;
  detailBackdrop: boolean;
  defaultPlayer: 'web' | 'mpv';
  preferredSubs: 'on' | 'off';
  subtitleSize: SubtitleSize;
  subtitleHonorifics: boolean;
  subtitleSoundDescriptions: boolean;
  autoPlay: boolean;
  autoSkipSegments: boolean;
  skipRecaps: boolean;
  autoNext: boolean;
  seekThumbnails: boolean;
  syncplayEnabled: boolean;
  syncplayServer: string;
  syncplayAutoReady: boolean;
  chatColor?: string;
  chatPopupModes: ChatPopupModes;
  chatSound: boolean;
  chatSoundVolume: number;
  lastSyncplayRoom?: string;
  savedSyncplayRooms?: SavedRoom[];
  anilistConnected: boolean;
  anilistUsername?: string;
  anilistAutoSync: boolean;
  /** Marks what the AniList list says was seen. */
  anilistHistory: boolean;
}

export interface WatchThresholds {
  minResumePct: number;
  maxResumePct: number;
  minResumeDurationSeconds: number;
}

export const DEFAULT_WATCH_THRESHOLDS: WatchThresholds = {
  minResumePct: 5,
  maxResumePct: 90,
  minResumeDurationSeconds: 300,
};
