import type { SavedAniListMatch } from '../types.js';
import type { AniListIndex, LibraryEpisode, MatchedPart } from './anilistLibraryMatch.js';
import type { JellyfinItemDto } from './jellyfinClient.js';

/**
 * A card stands for one AniList entry, so nothing has to be searched for it. Its key is only used
 * to save what the user chose instead: another entry, or not to sync.
 */

/** Which episode of which entry an installed episode is. */
export interface CardPlace {
  entryId: number;
  own: number;
  episode: LibraryEpisode;
}

/** Null when titles like this one are no cards. */
export type PlaceCards = (item: JellyfinItemDto, episodes: LibraryEpisode[]) => CardPlace[] | null;

/** What a rewatch of a card is saved under, too. */
export const cardTitleOf = (entryId: number) => `al-${entryId}`;

export const cardKeyOf = (entryId: number) => `${cardTitleOf(entryId)}:1`;

export function readCardKey(key: string): number | null {
  return Number(/^al-([1-9]\d{0,9}):1$/.exec(key)?.[1]) || null;
}

/** The entry of a card, or what the user chose for it. */
export function matchOfCard(
  matches: Record<string, SavedAniListMatch>,
  entryId: number
): SavedAniListMatch {
  return matches[cardKeyOf(entryId)] ?? { mediaId: entryId, localTitle: '', season: 1, confirmed: false };
}

/** The stretches of a title that belong to each card. */
export function toCardParts(
  places: CardPlace[],
  list: AniListIndex,
  matches: Record<string, SavedAniListMatch>
): MatchedPart[] {
  const parts: MatchedPart[] = [];
  const inOrder = [...places].sort(
    ({ episode: a }, { episode: b }) => a.season - b.season || a.number - b.number
  );
  for (const { entryId, own, episode } of inOrder) {
    const startsAt = episode.number - own + 1;
    const last = parts.at(-1);
    if (last?.card === entryId && last.season === episode.season && last.startsAt === startsAt) {
      last.to = episode.lastNumber;
      continue;
    }
    const { mediaId } = matchOfCard(matches, entryId);
    parts.push({
      season: episode.season,
      startsAt,
      from: episode.number,
      to: episode.lastNumber,
      card: entryId,
      mediaId,
      entry: mediaId === null ? undefined : list.get(mediaId),
    });
  }
  return parts;
}
