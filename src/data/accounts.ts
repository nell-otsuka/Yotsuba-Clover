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
    id: 'user-nelly',
    username: 'Nelly',
    displayName: 'Nelly',
    role: 'admin',
    accent: 'white',
    defaultTab: 'anime',
    defaultPlayer: 'web',
    preferredAudio: 'original',
    preferredSubs: 'always-en',
    autoPlay: true,
    autoSkipIntro: true,
    autoNext: true,
    syncplayServer: 'syncplay.example.ts.net:8999',
    syncplayRoom: 'Watch Party',
    syncplayAutoReady: true,
    mpvPath: 'C:\\Tools\\MPV\\mpv.exe',
    syncplayPath: 'C:\\Tools\\Syncplay\\Syncplay.exe',
    anilistConnected: true,
    anilistUsername: 'Nelly',
    anilistAutoSync: true,
    anilistThresholdPct: 85,
    autoApproveRequests: true,
    allowedCategories: ['anime', 'movies', 'tv'],
  },
  {
    id: 'user-mika',
    username: 'Mika',
    displayName: 'Mika',
    role: 'member',
    avatarUrl: AVATAR_PRESETS[1],
    accent: 'sakura',
    defaultTab: 'anime',
    defaultPlayer: 'web',
    preferredAudio: 'original',
    preferredSubs: 'always-en',
    autoPlay: true,
    autoSkipIntro: true,
    autoNext: true,
    syncplayServer: 'syncplay.example.ts.net:8999',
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
