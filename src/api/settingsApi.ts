import { apiFetch } from './client';

export interface GeneralSettings {
  bannerRotationSec: number;
  keepSeeding: boolean;
  /** Two letters. */
  subtitleLanguage: string;
  quality: 2160 | 1080 | 720;
  checkSubtitles: boolean;
  libraries: Record<string, LibraryUse>;
  /** People connect AniList by signing in there. Otherwise they copy and paste a token. */
  anilistSignIn: boolean;
  /** Where people open the app. Blank until it is needed. */
  appAddress: string;
  setupDone: boolean;
}

/** `normal` follows the type of the library in Jellyfin. */
export type LibraryUse = 'normal' | 'anime' | 'hidden';

export interface MediaLibrary {
  id: string;
  name: string;
  type: 'movies' | 'tv' | 'mixed';
  use: LibraryUse;
}

/** What an admin can choose from. */
export interface HostChoices {
  languages: { code: string; name: string }[];
  libraries: MediaLibrary[];
  /** The server knows the secret that signing in on AniList needs. */
  canSignInOnAniList: boolean;
}

export interface SubtitleAccount {
  /** The OpenSubtitles.com username, when an account is set. */
  username: string | null;
  status: 'on' | 'wrong' | 'off';
  /** The server checks a login before saving it. */
  checksLogin: boolean;
}

export const settingsApi = {
  getGeneral: () => apiFetch<GeneralSettings>('/api/settings/general'),
  getChoices: () => apiFetch<HostChoices>('/api/settings/choices'),
  updateGeneral: (patch: Partial<GeneralSettings>) =>
    apiFetch<GeneralSettings>('/api/settings/general', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  getSubtitleAccount: () => apiFetch<SubtitleAccount>('/api/settings/subtitles'),
  saveSubtitleAccount: (username: string, password: string) =>
    apiFetch<SubtitleAccount>('/api/settings/subtitles', {
      method: 'PUT',
      body: JSON.stringify({ username, password }),
    }),
  removeSubtitleAccount: () =>
    apiFetch<SubtitleAccount>('/api/settings/subtitles', { method: 'DELETE' }),
};
