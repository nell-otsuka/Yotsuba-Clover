export type AccentId =
  | 'white'
  | 'sakura'
  | 'ice'
  | 'emerald'
  | 'amber'
  | 'crimson'
  | 'violet';

export type CategoryTab = 'anime' | 'movies' | 'tv';

export type UserRole = 'admin' | 'moderator' | 'member';

export interface UserProfilePrefs {
  /** Stored role for non-admins. Admin status always comes from Jellyfin. */
  role?: Exclude<UserRole, 'admin'>;
  displayName?: string;
  accent: AccentId;
  detailBackdrop: boolean;
  defaultTab: CategoryTab;
  defaultPlayer: 'web' | 'mpv';
  preferredSubs: 'always-en' | 'off';
  autoPlay: boolean;
  autoSkipIntro: boolean;
  autoNext: boolean;
  seekThumbnails: boolean;
  syncplayEnabled: boolean;
  syncplayServer: string;
  syncplayRoom: string;
  syncplayAutoReady: boolean;
  mpvPath: string;
  syncplayPath: string;
  anilistConnected: boolean;
  anilistUsername?: string;
  anilistToken?: string;
  anilistAutoSync: boolean;
  anilistThresholdPct: number;
}

export interface SessionRecord {
  sessionId: string;
  userId: string;
  username: string;
  isAdmin: boolean;
  jellyfinToken: string;
  createdAt: string;
}

export interface HydratedUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  avatarUrl?: string;
  accent: AccentId;
  detailBackdrop: boolean;
  defaultTab: CategoryTab;
  defaultPlayer: 'web' | 'mpv';
  preferredSubs: 'always-en' | 'off';
  autoPlay: boolean;
  autoSkipIntro: boolean;
  autoNext: boolean;
  seekThumbnails: boolean;
  syncplayEnabled: boolean;
  syncplayServer: string;
  syncplayRoom: string;
  syncplayAutoReady: boolean;
  mpvPath: string;
  syncplayPath: string;
  anilistConnected: boolean;
  anilistUsername?: string;
  anilistAutoSync: boolean;
  anilistThresholdPct: number;
  autoApproveRequests: boolean;
  allowedCategories: CategoryTab[];
}

export interface JellyfinUserDto {
  Id: string;
  Name: string;
  HasPassword?: boolean;
  PrimaryImageTag?: string;
  Policy?: {
    IsAdministrator?: boolean;
  };
}
