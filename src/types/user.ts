export type CategoryTab = 'anime' | 'movies' | 'tv';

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
  role: 'admin' | 'member';
  avatarUrl?: string;
  accent: AccentId;
  defaultTab: CategoryTab;
  defaultPlayer: 'web' | 'mpv';
  preferredAudio: 'original' | 'english';
  preferredSubs: 'always-en' | 'forced' | 'off';
  autoPlay: boolean;
  autoSkipIntro: boolean;
  autoNext: boolean;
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
