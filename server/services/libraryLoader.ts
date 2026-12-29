import { sleep } from '../utils/sleep.js';
import { JellyfinClient, JellyfinError, JellyfinItemDto } from './jellyfinClient.js';
import { LibraryUse, MediaLibrary, readLibraries } from './mediaLibraries.js';
import { groupBySeries } from './seriesSize.js';

export interface LoadedLibrary {
  library: MediaLibrary;
  /** Movies and series. */
  items: JellyfinItemDto[];
  episodesBySeries: Map<string, JellyfinItemDto[]>;
  /** Jellyfin could not read it this time, so nothing in it does not mean that it is empty. */
  isUnread?: boolean;
}

type LibraryReader = Pick<
  JellyfinClient,
  'getUserViews' | 'getLibraryItems' | 'getLibraryEpisodes'
>;

/** Jellyfin sometimes stumbles over a single request, most of all right after it started. */
const RETRY_MS = 300;

/** Everything in the libraries a user can see, without the hidden ones. */
export async function loadLibraries(
  jellyfin: LibraryReader,
  user: { userId: string; jellyfinToken: string },
  uses: Record<string, LibraryUse> | undefined,
  isWanted: (library: MediaLibrary) => boolean = () => true
): Promise<LoadedLibrary[]> {
  const { userId, jellyfinToken } = user;
  const views = await jellyfin.getUserViews(userId, jellyfinToken);
  const libraries = readLibraries(views, uses).filter(
    (library) => library.use !== 'hidden' && isWanted(library)
  );
  const load = async (library: MediaLibrary): Promise<LoadedLibrary> => {
    const [items, episodes] = await Promise.all([
      jellyfin.getLibraryItems(userId, jellyfinToken, library.id),
      library.type === 'movies'
        ? []
        : jellyfin.getLibraryEpisodes(userId, jellyfinToken, library.id),
    ]);
    return { library, items, episodesBySeries: groupBySeries(episodes) };
  };
  const results = await Promise.allSettled(
    libraries.map((library) =>
      load(library).catch(async (err) => {
        if (!(err instanceof JellyfinError) || err.status < 500) throw err;
        await sleep(RETRY_MS);
        return load(library);
      })
    )
  );
  const failed = results.find((result) => result.status === 'rejected');
  // One library that cannot be read never hides the others
  if (failed && results.every((result) => result.status === 'rejected')) throw failed.reason;
  return results.map((result, i) => {
    if (result.status === 'fulfilled') return result.value;
    console.warn(`[library] ${libraries[i].name} could not be read:`, result.reason);
    return { library: libraries[i], items: [], episodesBySeries: new Map(), isUnread: true };
  });
}

/** Every library with anime. Throws when one cannot be read, for what needs all of them. */
export async function loadAnimeLibraries(
  jellyfin: LibraryReader,
  user: { userId: string; jellyfinToken: string },
  uses: Record<string, LibraryUse>
): Promise<LoadedLibrary[]> {
  const libraries = await loadLibraries(jellyfin, user, uses, ({ use }) => use === 'anime');
  if (libraries.some((library) => library.isUnread)) throw new Error('Jellyfin does not answer');
  return libraries;
}
