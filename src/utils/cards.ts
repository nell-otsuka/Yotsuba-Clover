import type { Download, MediaItem, RecentImport } from '../types';
import { isExtraSpecial, isMovieFormat, mediaTypeOf, shownNumber } from './format';

/** Which card of the library something belongs to. A series can be one card, or one for each AniList entry. */

interface TitleRef {
  tmdbId: number;
  entryId?: number;
  format: MediaItem['format'];
}

/** Two cards of different AniList entries are not the same title. */
export function isSameTitle(a: TitleRef, b: TitleRef): boolean {
  if (a.entryId && b.entryId) return a.entryId === b.entryId;
  return (
    a.tmdbId > 0 && a.tmdbId === b.tmdbId && isMovieFormat(a.format) === isMovieFormat(b.format)
  );
}

/** The same card, also after its id changed because it was installed. */
export function isSameCard(a: TitleRef & { id: string }, b: TitleRef & { id: string }): boolean {
  return a.id === b.id || (a.entryId === b.entryId && isSameTitle(a, b));
}

/** How Sonarr and Radarr's list of automatic downloads calls a title. */
export const autoDownloadKeyOf = ({ entryId, tmdbId, format }: TitleRef): string =>
  entryId && !isMovieFormat(format) ? `al-${entryId}` : `tmdb-${mediaTypeOf(format)}-${tmdbId}`;

/** Whether these episodes are on a card. Without numbers, whether anything of the season is. */
export function holdsEpisodes(
  item: Pick<MediaItem, 'entryId' | 'joined'>,
  season: number,
  numbers: number[] = []
): boolean {
  const run = item.joined?.[season];
  if (!item.entryId) return true;
  if (!run) return false;
  if (numbers.length === 0) return true;
  return numbers.some((number) => {
    if (run.numbers) return run.numbers[number] !== undefined;
    const own = shownNumber(item, number, season);
    return own >= 1 && own <= run.to && !isExtraSpecial(item, season, number);
  });
}

type Part = Pick<Download, 'tmdbId' | 'format' | 'season'> &
  Partial<Pick<Download, 'entryId' | 'alsoSeasons'>> & { episodes: (number | { number: number })[] };

/** The cards a download or an import belongs to. The first one, when none says so. */
export function findOwners(items: MediaItem[], part: Part): MediaItem[] {
  const { season, alsoSeasons = [], entryId } = part;
  const own = items.filter((item) => isSameTitle(item, part));
  const cards = own.filter((item) => item.entryId);
  if (cards.length === 0 || season === null) return own;
  if (entryId) return cards;
  const numbers = part.episodes.map((e) => (typeof e === 'number' ? e : e.number));
  const holding = cards.filter(
    (card) => holdsEpisodes(card, season, numbers) || alsoSeasons.some((s) => holdsEpisodes(card, s))
  );
  return holding.length > 0 ? holding : [own.find((item) => !item.entryId) ?? cards[0]];
}

export const findOwner = (items: MediaItem[], part: Part | (RecentImport & Part)) =>
  findOwners(items, part)[0] as MediaItem | undefined;

/** The entry of a card, from its address. */
export function parseCardId(itemId: string): number | null {
  return Number(/^al-([1-9]\d{0,9})$/.exec(itemId)?.[1]) || null;
}

export function parseTmdbItemId(
  itemId: string
): { mediaType: 'movie' | 'tv'; tmdbId: number } | null {
  const match = /^tmdb-(movie|tv)-(\d+)$/.exec(itemId);
  if (!match) return null;
  const tmdbId = Number.parseInt(match[2], 10);
  if (!Number.isSafeInteger(tmdbId) || tmdbId <= 0) return null;
  return { mediaType: match[1] as 'movie' | 'tv', tmdbId };
}

function matchesAddress(item: MediaItem, itemId: string): boolean {
  if (item.id === itemId || (item.entryId && `jf-${item.jellyfinId}` === itemId)) return true;
  const tmdb = parseTmdbItemId(itemId);
  return Boolean(
    tmdb && item.tmdbId === tmdb.tmdbId && mediaTypeOf(item.format) === tmdb.mediaType
  );
}

/** Addresses from before a series had cards lead to the one with that episode. */
export function findByAddress(
  items: MediaItem[],
  itemId: string,
  { season, episode }: { season?: number | 'all'; episode?: number } = {}
): MediaItem | undefined {
  const found = items.filter((item) => matchesAddress(item, itemId));
  const numbers = episode === undefined ? [] : [episode];
  const owner =
    typeof season === 'number'
      ? found.find((item) => item.entryId && holdsEpisodes(item, season, numbers))
      : undefined;
  return owner ?? found.find((item) => item.id === itemId) ?? found[0];
}
