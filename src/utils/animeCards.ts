import type { MediaItem } from '../types';
import { mediaTypeOf } from './format';

/** `tv:<TMDB id>` or `movie:<TMDB id>`, the way the server names a title. */
export function titleKeyOf(item: Pick<MediaItem, 'format' | 'tmdbId'>): string {
  return `${mediaTypeOf(item.format)}:${item.tmdbId}`;
}

export function readTitleKey(key: string) {
  const [type, id] = key.split(':');
  const mediaType = type === 'movie' ? ('movie' as const) : ('tv' as const);
  return { mediaType, tmdbId: Number(id), itemId: `tmdb-${mediaType}-${id}` };
}

export function findTitle(items: MediaItem[], key: string): MediaItem | undefined {
  return items.find((item) => item.tmdbId > 0 && titleKeyOf(item) === key);
}

/**
 * An AniList entry keeps its own name, cover and score. The rest comes from the title in the
 * library, but only when no other entry shares it: nobody knows yet which one is installed.
 */
export function withStateOf(card: MediaItem, own: MediaItem): MediaItem {
  if (card.anilist?.isShared) return { ...card, libraryStatus: 'saved', inWatchlist: true };
  const { id, anilist, title, originalTitle, year, releaseDate, releaseStatus } = card;
  const { rating, ratingVotes, poster, backdrop } = card;
  return {
    ...own,
    id, anilist, title, originalTitle, year, releaseDate, releaseStatus,
    rating, ratingVotes, poster, backdrop,
  };
}
