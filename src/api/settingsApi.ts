import type { Collection } from '../utils/collections';
import type { OptionalService } from '../utils/features';
import { apiFetch } from './client';

export type AnimeSource = 'anilist' | 'tmdb';

export interface GeneralSettings {
  bannerRotationSec: number;
  keepSeeding: boolean;
  /** Two letters. */
  subtitleLanguage: string;
  quality: 2160 | 1080 | 720;
  checkSubtitles: boolean;
  libraries: Record<string, LibraryUse>;
  /** What an admin set up, or null for the usual ones. */
  collections: Collection[] | null;
  /** Whether anime is a card for each AniList entry, or a card for each series with the titles of TMDB. */
  animeSeries: AnimeSource;
  animeMovies: AnimeSource;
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
  /** As Jellyfin sees them. */
  folders: string[];
}

export interface FolderListing {
  /** Blank for the list of drives. */
  path: string;
  /** One level up, or null at the top. */
  parent: string | null;
  folders: { name: string; path: string }[];
}

/** What a collection can be filled from and where its downloads can go. */
export interface CollectionChoices {
  /** Collections made in Jellyfin. */
  boxSets: { id: string; name: string }[];
  movieFolders: string[];
  seriesFolders: string[];
}

/** What an admin can choose from. */
export interface HostChoices {
  languages: { code: string; name: string }[];
  libraries: MediaLibrary[];
  /** The libraries are missing, because Jellyfin does not answer. */
  isJellyfinAway?: boolean;
  /** Jellyfin still looks for titles, for example of a new library. */
  isScanning: boolean;
}

export type ServiceId = OptionalService | 'jellyfin' | 'gluetun' | 'opensubtitles';

export type ServiceField =
  'address' | 'apiKey' | 'username' | 'password' | 'container' | 'secondContainer' | 'insecure';

export interface ServiceState {
  id: ServiceId;
  isOn: boolean;
  /** Works without being set up, so there is nothing to remove. */
  isFound?: boolean;
  /** A secret is never told: `set` was entered, `found` was found by itself. */
  fields: Partial<Record<ServiceField, string>>;
}

/** What someone typed. A secret that is left out stays as it is, and null forgets it. */
export type ServiceEntry = Partial<Record<ServiceField, string | null>>;

/** A service that runs nearby and is not in use. */
export interface FoundService {
  id: ServiceId;
  address: string;
  /** It still needs a key or a password. */
  needsMore: boolean;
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
  getCollectionChoices: () => apiFetch<CollectionChoices>('/api/settings/collections'),

  getBoxSetTitles: (id: string) =>
    apiFetch<{ titles: string[] }>(`/api/settings/collections/${encodeURIComponent(id)}`),

  getChoices: () => apiFetch<HostChoices>('/api/settings/choices'),
  updateGeneral: (patch: Partial<GeneralSettings>) =>
    apiFetch<GeneralSettings>('/api/settings/general', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  /** Folders that Jellyfin can see. */
  getFolders: (path: string) =>
    apiFetch<FolderListing>(`/api/settings/libraries/folders?path=${encodeURIComponent(path)}`),
  createLibrary: (library: Omit<MediaLibrary, 'id'>) =>
    apiFetch<{ id: string }>('/api/settings/libraries', {
      method: 'POST',
      body: JSON.stringify(library),
    }),
  updateLibrary: (id: string, library: Omit<MediaLibrary, 'id' | 'type'>) =>
    apiFetch<unknown>(`/api/settings/libraries/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(library),
    }),
  removeLibrary: (id: string) =>
    apiFetch<unknown>(`/api/settings/libraries/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getServices: () => apiFetch<ServiceState[]>('/api/settings/services'),
  findServices: () => apiFetch<FoundService[]>('/api/settings/services/found'),
  saveService: (id: ServiceId, entry: ServiceEntry) =>
    apiFetch<ServiceState[]>(`/api/settings/services/${id}`, {
      method: 'PUT',
      body: JSON.stringify(entry),
    }),
  removeService: (id: ServiceId) =>
    apiFetch<ServiceState[]>(`/api/settings/services/${id}`, { method: 'DELETE' }),
  /** The server keeps it like a service, but it is a plain setting. Empty when there is none. */
  getMediaFolder: async () => {
    const services =
      await apiFetch<{ id: string; fields: ServiceState['fields'] }[]>('/api/settings/services');
    return services.find(({ id }) => id === 'storage')?.fields.address ?? '';
  },
  saveMediaFolder: (address: string) =>
    apiFetch<unknown>(
      '/api/settings/services/storage',
      address ? { method: 'PUT', body: JSON.stringify({ address }) } : { method: 'DELETE' }
    ),
  getSubtitleAccount: () => apiFetch<SubtitleAccount>('/api/settings/subtitles'),
  saveSubtitleAccount: (username: string, password: string) =>
    apiFetch<SubtitleAccount>('/api/settings/subtitles', {
      method: 'PUT',
      body: JSON.stringify({ username, password }),
    }),
  removeSubtitleAccount: () =>
    apiFetch<SubtitleAccount>('/api/settings/subtitles', { method: 'DELETE' }),
};
