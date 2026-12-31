import type { MediaItem } from '../types';
import { mediaTypeOf } from './format';

/** `tv:<TMDB id>` or `movie:<TMDB id>`, the way the server names a title. */
export function titleKeyOf(item: Pick<MediaItem, 'format' | 'tmdbId'>): string {
  return `${mediaTypeOf(item.format)}:${item.tmdbId}`;
}

/** The same for everything, but every card of an AniList entry has its own. */
export const cardKeyOf = (item: Pick<MediaItem, 'format' | 'tmdbId' | 'entryId'>) =>
  item.entryId ? `al:${item.entryId}` : titleKeyOf(item);

export function readTitleKey(key: string) {
  const [type, id] = key.split(':');
  const mediaType = type === 'movie' ? ('movie' as const) : ('tv' as const);
  return { mediaType, tmdbId: Number(id), itemId: `tmdb-${mediaType}-${id}` };
}

export function findTitle(items: MediaItem[], key: string): MediaItem | undefined {
  return items.find((item) => item.tmdbId > 0 && titleKeyOf(item) === key);
}

/** `SIDE_STORY` is Side Story. */
const nameRelation = (relation: string) =>
  relation
    .split('_')
    .map((word) => word.charAt(0) + word.slice(1).toLowerCase())
    .join(' ');

/** What AniList links to an entry, as it is in the library when it is there. */
export function listRelations({ related = [] }: MediaItem, library: MediaItem[]) {
  return related.map(({ relation, item }) => ({
    item: library.find(({ entryId }) => entryId === item.entryId) ?? item,
    // Further away in the series there is no link to name, so the card shows its year
    note: relation === 'SAME_SERIES' ? undefined : nameRelation(relation),
  }));
}

/** What to go on with after the last episode: the sequel that came out first, when it is installed. */
export function findSequel({ related = [] }: MediaItem, library: MediaItem[]): MediaItem | undefined {
  const sequel = related.find(({ relation }) => relation === 'SEQUEL')?.item;
  return library.find(
    (item) => item.entryId === sequel?.entryId && Boolean(sequel) && item.libraryStatus === 'ready'
  );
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
