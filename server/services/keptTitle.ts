import { CatalogMediaEntry, CatalogStore } from '../store/catalogStore.js';
import { isMovieFormat } from './arrRequest.js';
import { SeerrClient } from './seerrClient.js';

export type KeptTitle = Omit<CatalogMediaEntry, 'poster' | 'backdrop' | 'addedAt'>;

/**
 * Keeps a title on the list after its files were deleted. Jellyfin removes its pictures together
 * with the files, so the title gets the TMDB ones, or none when TMDB cannot be reached.
 */
export async function keepTitle(
  catalog: CatalogStore,
  seerr: Pick<SeerrClient, 'getMediaDetail'>,
  title: KeptTitle
): Promise<CatalogMediaEntry> {
  const detail = await seerr
    .getMediaDetail(isMovieFormat(title.format) ? 'movie' : 'tv', title.tmdbId)
    .catch(() => null);
  const poster = detail?.poster ?? '';
  return catalog.upsert({ ...title, poster, backdrop: detail?.backdrop || poster });
}
