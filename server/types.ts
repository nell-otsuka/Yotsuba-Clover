export type AccentId =
  | 'white'
  | 'sakura'
  | 'ice'
  | 'emerald'
  | 'amber'
  | 'crimson'
  | 'violet';

export type CategoryTab = 'anime' | 'movies' | 'tv';

export interface CastMemberDto {
  name: string;
  character: string;
  profile: string | null;
}

export type SubtitleSize = 'small' | 'normal' | 'large' | 'xlarge';

export interface SavedAniListMatch {
  /** Null means the user chose not to sync this title. */
  mediaId: number | null;
  /** The title in the library and its season, to list matches in Settings. */
  localTitle: string;
  season: number;
  /** The AniList entry as shown to the user. */
  title?: string;
  cover?: string | null;
  format?: string | null;
  year?: number | null;
  /** False when the app picked it as a sure match, true when the user chose it. */
  confirmed: boolean;
}

export type UserRole = 'admin' | 'moderator' | 'member';

export interface UserProfilePrefs {
  /** Stored role for non-admins. Admin status always comes from Jellyfin. */
  role?: Exclude<UserRole, 'admin'>;
  displayName?: string;
  accent: AccentId;
  detailBackdrop: boolean;
  defaultPlayer: 'web' | 'mpv';
  preferredSubs: 'always-en' | 'off';
  subtitleSize: SubtitleSize;
  subtitleHonorifics: boolean;
  autoPlay: boolean;
  autoSkipSegments: boolean;
  autoNext: boolean;
  seekThumbnails: boolean;
  syncplayEnabled: boolean;
  syncplayServer: string;
  syncplayRoom: string;
  syncplayAutoReady: boolean;
  anilistConnected: boolean;
  anilistUsername?: string;
  anilistToken?: string;
  /** The AniList entry this user chose or accepted per title and season, keyed `itemId:season`. */
  anilistMatches?: Record<string, SavedAniListMatch>;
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
  defaultPlayer: 'web' | 'mpv';
  preferredSubs: 'always-en' | 'off';
  subtitleSize: SubtitleSize;
  subtitleHonorifics: boolean;
  autoPlay: boolean;
  autoSkipSegments: boolean;
  autoNext: boolean;
  seekThumbnails: boolean;
  syncplayEnabled: boolean;
  syncplayServer: string;
  syncplayRoom: string;
  syncplayAutoReady: boolean;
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
    IsHidden?: boolean;
  };
}
