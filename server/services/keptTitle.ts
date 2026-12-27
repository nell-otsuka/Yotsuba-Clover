import type { ArtworkStore } from '../store/artworkStore.js';
import type { CatalogMediaEntry, CatalogStore } from '../store/catalogStore.js';
import { isMovieFormat } from './arrRequest.js';
import type { SeerrClient } from './seerrClient.js';

export type KeptTitle = Omit<CatalogMediaEntry, 'poster' | 'backdrop' | 'addedAt'>;

/**
 * Keeps a title on the list after its files were deleted. Preserves any custom artwork stored in
 * Yotsuba; otherwise falls back to TMDB artwork from Seerr.
 */
export async function keepTitle(
  catalog: CatalogStore,
  seerr: Pick<SeerrClient, 'getMediaDetail'>,
  title: KeptTitle,
  artwork?: Pick<ArtworkStore, 'getUrls'>
): Promise<CatalogMediaEntry & { artworkBytes?: number }> {
  const mediaType = isMovieFormat(title.format) ? 'movie' : 'tv';
  const custom = artwork ? artwork.getUrls(mediaType, title.tmdbId) : { artworkBytes: 0 };
  const detail = await seerr
    .getMediaDetail(mediaType, title.tmdbId)
    .catch(() => null);
  const poster = custom.poster || detail?.poster || '';
  const backdrop = custom.backdrop || detail?.backdrop || poster;
  const saved = catalog.upsert({ ...title, poster, backdrop });
  return custom.artworkBytes > 0 ? { ...saved, artworkBytes: custom.artworkBytes } : saved;
}
