import type { CategoryTab } from '../types.js';
import type { JellyfinViewDto } from './jellyfinClient.js';

/** What an admin chose for a library. `normal` follows its type in Jellyfin. */
export type LibraryUse = 'normal' | 'anime' | 'hidden';
export const LIBRARY_USES: readonly LibraryUse[] = ['normal', 'anime', 'hidden'];

export interface MediaLibrary {
  id: string;
  name: string;
  /** A mixed library holds movies and series. */
  type: 'movies' | 'tv' | 'mixed';
  use: LibraryUse;
}

const TYPES: Record<string, MediaLibrary['type']> = { movies: 'movies', tvshows: 'tv' };
const ANIME_NAME = /anim[eé]s?\b|アニメ/i;
const ORDER: CategoryTab[] = ['anime', 'movies', 'tv'];

/** The movie and series libraries. Music, photos, collections and so on are left out. */
export function readLibraries(
  views: JellyfinViewDto[],
  uses: Record<string, LibraryUse> = {}
): MediaLibrary[] {
  return views.flatMap((view) => {
    const type = view.CollectionType ? TYPES[view.CollectionType] : 'mixed';
    if (!type) return [];
    const use = uses[view.Id] ?? (ANIME_NAME.test(view.Name) ? 'anime' : 'normal');
    return [{ id: view.Id, name: view.Name, type, use }];
  });
}

/** The categories that have a library, or all of them while there is none. */
export function listCategories(libraries: MediaLibrary[]): CategoryTab[] {
  const found = new Set(
    libraries.flatMap(({ type, use }): CategoryTab[] => {
      if (use === 'hidden') return [];
      if (use === 'anime') return ['anime'];
      return type === 'mixed' ? ['movies', 'tv'] : [type];
    })
  );
  return found.size > 0 ? ORDER.filter((c) => found.has(c)) : ORDER;
}
