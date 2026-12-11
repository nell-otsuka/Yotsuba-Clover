import { apiFetch } from './client';

export interface GeneralSettings {
  bannerRotationSec: number;
}

export const settingsApi = {
  getGeneral: () => apiFetch<GeneralSettings>('/api/settings/general'),
  updateGeneral: (patch: GeneralSettings) =>
    apiFetch<GeneralSettings>('/api/settings/general', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
};
