import { CategoryTab, MediaItem } from '../types';
import { CATEGORIES } from './categories';
import { Collection, DEFAULT_COLLECTIONS } from './collections';
import { isMovieFormat } from './format';

/** Services a host can leave out. The server only names the ones it uses. */
export type OptionalService =
  'seerr' | 'sonarr' | 'radarr' | 'prowlarr' | 'bazarr' | 'qbit' | 'syncplay' | 'anilist';

export const ALL_SERVICES: OptionalService[] = [
  'seerr',
  'sonarr',
  'radarr',
  'prowlarr',
  'bazarr',
  'qbit',
  'syncplay',
  'anilist',
];

export const SERVICE_NAMES: Record<OptionalService, string> = {
  seerr: 'Seerr',
  sonarr: 'Sonarr',
  radarr: 'Radarr',
  prowlarr: 'Prowlarr',
  bazarr: 'Bazarr',
  qbit: 'qBittorrent',
  syncplay: 'Syncplay',
  anilist: 'AniList',
};

/** What this host has and wants, as told by the server. */
export interface HostInfo {
  services: OptionalService[];
  /** Categories that have a library. */
  categories: CategoryTab[];
  /** The collections this person sees, in order. */
  collections: Collection[];
  subtitleLanguage: { code: string; name: string; codes: string[] };
  /** False until an admin has been through the first setup. */
  setupDone: boolean;
}

export const FULL_HOST: HostInfo = {
  services: ALL_SERVICES,
  categories: CATEGORIES,
  collections: DEFAULT_COLLECTIONS,
  subtitleLanguage: { code: 'en', name: 'English', codes: ['en', 'eng'] },
  setupDone: true,
};

export interface Features extends HostInfo {
  discover: boolean;
  schedule: boolean;
  downloads: boolean;
  indexers: boolean;
  torrents: boolean;
  subtitleSearch: boolean;
  syncplay: boolean;
  anilist: boolean;
  /** Whether a release can be picked and downloaded for this kind of title. */
  canDownload: (format: MediaItem['format']) => boolean;
  /** The same, for the person who is signed in. */
  canPick: (format: MediaItem['format']) => boolean;
  /** Whether files of this kind of title can be deleted. */
  canDelete: (format: MediaItem['format']) => boolean;
}

/** What the app can do on this host. */
export function readFeatures(host: HostInfo, isAdmin = false): Features {
  const { services } = host;
  const has = (service: OptionalService) => services.includes(service);
  const manages = (format: MediaItem['format']) => has(isMovieFormat(format) ? 'radarr' : 'sonarr');
  const canDownload = (format: MediaItem['format']) =>
    manages(format) && has('prowlarr') && has('qbit');
  return {
    ...host,
    discover: has('seerr'),
    schedule: has('sonarr') || has('radarr'),
    downloads: has('sonarr') || has('radarr') || has('qbit'),
    indexers: has('prowlarr'),
    torrents: has('qbit'),
    subtitleSearch: has('bazarr'),
    syncplay: has('syncplay'),
    anilist: has('anilist'),
    canDownload,
    canPick: (format) => isAdmin && canDownload(format),
    canDelete: manages,
  };
}
