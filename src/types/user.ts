export type CategoryTab = 'anime' | 'movies' | 'tv';

export type UserRole = 'admin' | 'moderator' | 'member';

export type NavTab =
  | CategoryTab
  | 'discover'
  | 'downloads'
  | 'schedule'
  | 'system'
  | 'settings';

export type AccentId =
  | 'white'
  | 'sakura'
  | 'ice'
  | 'emerald'
  | 'amber'
  | 'crimson'
  | 'violet';

export interface UserAccount {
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
