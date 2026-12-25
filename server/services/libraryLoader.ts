import { JellyfinClient, JellyfinItemDto } from './jellyfinClient.js';
import { LibraryUse, MediaLibrary, readLibraries } from './mediaLibraries.js';
import { groupBySeries } from './seriesSize.js';

export interface LoadedLibrary {
  library: MediaLibrary;
  /** Movies and series. */
  items: JellyfinItemDto[];
  episodesBySeries: Map<string, JellyfinItemDto[]>;
}

type LibraryReader = Pick<
  JellyfinClient,
  'getUserViews' | 'getLibraryItems' | 'getLibraryEpisodes'
>;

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
  return Promise.all(
    libraries.map(async (library) => {
      const [items, episodes] = await Promise.all([
        jellyfin.getLibraryItems(userId, jellyfinToken, library.id),
        library.type === 'movies'
          ? []
          : jellyfin.getLibraryEpisodes(userId, jellyfinToken, library.id),
      ]);
      return { library, items, episodesBySeries: groupBySeries(episodes) };
    })
  );
}
