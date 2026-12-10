import { AccentId, UserAccount } from '../types';

export interface AccentPreset {
  id: AccentId;
  name: string;
  hex: string;
  fg: string;
}

export const ACCENT_PRESETS: AccentPreset[] = [
  { id: 'white', name: 'Pure White', hex: '#ffffff', fg: '#09090b' },
  { id: 'sakura', name: 'Sakura', hex: '#f472b6', fg: '#09090b' },
  { id: 'ice', name: 'Ice Blue', hex: '#38bdf8', fg: '#09090b' },
  { id: 'emerald', name: 'Emerald', hex: '#34d399', fg: '#09090b' },
  { id: 'amber', name: 'Amber', hex: '#fbbf24', fg: '#09090b' },
  { id: 'crimson', name: 'Crimson', hex: '#fb7185', fg: '#09090b' },
  { id: 'violet', name: 'Violet', hex: '#a78bfa', fg: '#09090b' },
];

export const AVATAR_PRESETS = [
  'https://image.tmdb.org/t/p/w185/a5Mkd66GV1l3c9bZZtnvjUf33T2.jpg',
  'https://image.tmdb.org/t/p/w185/jxWuA4K0ZPkOQMeIgLlzaHSkgiV.jpg',
  'https://image.tmdb.org/t/p/w185/6aclsUgkBYm0868ZDyqegGHKTZt.jpg',
  'https://image.tmdb.org/t/p/w185/gEZVaoDeVK04HCmv0dJr6MGO9Se.jpg',
];

export const INITIAL_ACCOUNTS: UserAccount[] = [
  {
    id: 'user-admin',
    username: 'Admin',
    displayName: 'Admin',
    role: 'admin',
    accent: 'white',
    defaultTab: 'anime',
    detailBackdrop: true,
    defaultPlayer: 'web',
    preferredSubs: 'always-en',
    autoPlay: true,
    autoSkipIntro: true,
    autoNext: true,
    seekThumbnails: true,
    syncplayEnabled: true,
    syncplayServer: 'syncplay.pl:8999',
    syncplayRoom: 'Watch Party',
    syncplayAutoReady: true,
    mpvPath: '',
    syncplayPath: '',
    anilistConnected: false,
    anilistAutoSync: true,
    anilistThresholdPct: 85,
    autoApproveRequests: true,
    allowedCategories: ['anime', 'movies', 'tv'],
  },
  {
    id: 'user-member',
    username: 'Member',
    displayName: 'Member',
    role: 'member',
    avatarUrl: AVATAR_PRESETS[1],
    accent: 'sakura',
    defaultTab: 'anime',
    detailBackdrop: true,
    defaultPlayer: 'web',
    preferredSubs: 'always-en',
    autoPlay: true,
    autoSkipIntro: true,
    autoNext: true,
    seekThumbnails: true,
    syncplayEnabled: true,
    syncplayServer: 'syncplay.pl:8999',
    syncplayRoom: 'Watch Party',
    syncplayAutoReady: true,
    mpvPath: '',
    syncplayPath: '',
    anilistConnected: false,
    anilistAutoSync: true,
    anilistThresholdPct: 85,
    autoApproveRequests: false,
    allowedCategories: ['anime', 'movies', 'tv'],
  },
];
