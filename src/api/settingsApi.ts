import { apiFetch } from './client';

export interface GeneralSettings {
  bannerRotationSec: number;
  keepSeeding: boolean;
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
