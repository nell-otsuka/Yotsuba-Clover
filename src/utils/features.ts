import { MediaItem } from '../types';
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

export interface Features {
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
  /** Whether files of this kind of title can be deleted. */
  canDelete: (format: MediaItem['format']) => boolean;
}

/** What the app can do with the services of this host. */
export function readFeatures(services: OptionalService[]): Features {
  const has = (service: OptionalService) => services.includes(service);
  const manages = (format: MediaItem['format']) => has(isMovieFormat(format) ? 'radarr' : 'sonarr');
  return {
    discover: has('seerr'),
    schedule: has('sonarr') || has('radarr'),
    downloads: has('sonarr') || has('radarr') || has('qbit'),
    indexers: has('prowlarr'),
    torrents: has('qbit'),
    subtitleSearch: has('bazarr'),
    syncplay: has('syncplay'),
    anilist: has('anilist'),
    canDownload: (format) => manages(format) && has('prowlarr') && has('qbit'),
    canDelete: manages,
  };
}
