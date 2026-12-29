import { artworkOwnerOf, type ArtworkStore } from '../store/artworkStore.js';
import type { CatalogMediaEntry, CatalogStore } from '../store/catalogStore.js';
import { isMovieFormat } from './arrRequest.js';
import type { SeerrClient } from './seerrClient.js';

export type KeptTitle = Omit<CatalogMediaEntry, 'poster' | 'backdrop' | 'addedAt'> &
  Partial<Pick<CatalogMediaEntry, 'poster' | 'backdrop'>>;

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
  const owner = artworkOwnerOf(title);
  const custom = artwork ? artwork.getUrls(owner.kind, owner.id) : { artworkBytes: 0 };
  const detail = await seerr
    .getMediaDetail(mediaType, title.tmdbId)
    .catch(() => null);
  // A card has its own pictures, and those that were chosen by hand are among them
  const own = title.entryId ? title : custom;
  const poster = own.poster || detail?.poster || '';
  const backdrop = own.backdrop || detail?.backdrop || poster;
  const saved = catalog.upsert({ ...title, poster, backdrop });
  return custom.artworkBytes > 0 ? { ...saved, artworkBytes: custom.artworkBytes } : saved;
}
