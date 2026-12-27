import type { OptionalService } from '../config.js';
import type { ServerSettingsStore } from '../store/serverSettingsStore.js';
import { listLanguageCodes } from '../utils/languages.js';
import type { CategoryTab } from '../types.js';
import { getLanguage, Language } from '../utils/languages.js';
import type { JellyfinClient } from './jellyfinClient.js';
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

/** The app only opens after this, so a slow Jellyfin must not hold it up for long. */
const VIEWS_TIMEOUT_MS = 4_000;

export type HostInfoReader = (userId: string, token: string) => Promise<HostInfo>;

export function createHostInfoReader(
  getServices: () => OptionalService[],
  jellyfin: Pick<JellyfinClient, 'getUserViews'>,
  settings: ServerSettingsStore
): HostInfoReader {
  return async (userId, token) => {
    const { libraries, collections, subtitleLanguage, setupDone } = settings.get();
    const views = await jellyfin
      .getUserViews(userId, token, AbortSignal.timeout(VIEWS_TIMEOUT_MS))
      .catch(() => []);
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
