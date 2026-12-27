import { settingsApi } from '../api/settingsApi';
import type {
  CollectionChoices,
  FolderListing,
  GeneralSettings,
  MediaLibrary,
} from '../api/settingsApi';

/** Loads current general host settings. */
export function getGeneralSettings(): Promise<GeneralSettings> {
  return settingsApi.getGeneral();
}

/** Loads Jellyfin box sets and download folders available to collections. */
export function getCollectionChoices(): Promise<CollectionChoices> {
  return settingsApi.getCollectionChoices();
}

/** Loads the title IDs belonging to a Jellyfin box set. */
export function getBoxSetTitles(id: string): Promise<{ titles: string[] }> {
  return settingsApi.getBoxSetTitles(id);
}

/** Lists folders visible to Jellyfin at the given path. */
export function getFolders(path: string): Promise<FolderListing> {
  return settingsApi.getFolders(path);
}

/** Creates a new media library in Jellyfin. */
export function createLibrary(library: Omit<MediaLibrary, 'id'>): Promise<{ id: string }> {
  return settingsApi.createLibrary(library);
}

/** Updates an existing media library in Jellyfin. */
export function updateLibrary(
  id: string,
  library: Omit<MediaLibrary, 'id' | 'type'>
): Promise<unknown> {
  return settingsApi.updateLibrary(id, library);
}

/** Removes a media library from Jellyfin. */
export function removeLibrary(id: string): Promise<unknown> {
  return settingsApi.removeLibrary(id);
}

/** Reads the configured free-space check media folder path. */
export function getMediaFolder(): Promise<string> {
  return settingsApi.getMediaFolder();
}

/** Saves or clears the configured free-space check media folder path. */
export function saveMediaFolder(address: string): Promise<unknown> {
  return settingsApi.saveMediaFolder(address);
}
