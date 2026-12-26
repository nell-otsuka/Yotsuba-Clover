import { OptionalService } from '../config.js';
import { ServerSettingsStore } from '../store/serverSettingsStore.js';
import { listLanguageCodes } from '../store/subtitleVisibilityStore.js';
import { CategoryTab } from '../types.js';
import { getLanguage, Language } from '../utils/languages.js';
import { JellyfinClient } from './jellyfinClient.js';
import { Collection, listCollections } from './collections.js';
import { listCategories, readLibraries } from './mediaLibraries.js';

/** What this host has and wants. The app shows only what fits to it. */
export interface HostInfo {
  /** Optional services with an address. */
  services: OptionalService[];
  /** Categories that have a library. */
  categories: CategoryTab[];
  /** The collections this person sees, in order. */
  collections: Collection[];
  /** With every code a video file can use for it. */
  subtitleLanguage: Language & { codes: string[] };
  /** False until an admin has been through the first setup. */
  setupDone: boolean;
}

export type HostInfoReader = (userId: string, token: string) => Promise<HostInfo>;

export function createHostInfoReader(
  getServices: () => OptionalService[],
  jellyfin: Pick<JellyfinClient, 'getUserViews'>,
  settings: ServerSettingsStore
): HostInfoReader {
  return async (userId, token) => {
    const { libraries, collections, subtitleLanguage, setupDone } = settings.get();
    const views = await jellyfin.getUserViews(userId, token).catch(() => []);
    const categories = listCategories(readLibraries(views, libraries));
    return {
      services: getServices(),
      categories,
      collections: listCollections(collections, categories, userId),
      subtitleLanguage: {
        ...getLanguage(subtitleLanguage),
        codes: listLanguageCodes(subtitleLanguage),
      },
      setupDone,
    };
  };
}
