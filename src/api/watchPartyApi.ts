import { WatchParty } from '../types';
import { apiFetch } from './client';

export const watchPartyApi = {
  list: async () => (await apiFetch<{ parties: WatchParty[] }>('/api/watch-parties')).parties,
};
