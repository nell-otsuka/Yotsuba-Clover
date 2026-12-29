import type { SavedAniListMatch } from '../types.js';
import { matchOfCard, readCardKey } from './anilistCards.js';
import type { AniListMedia } from './anilistMatcher.js';

/**
 * One season in the library can be several entries on AniList, one after the other. The first is
 * saved as `<title>:<season>`, the ones after it as `<title>:<season>@<first episode>`.
 */
export interface SavedPart {
  key: string;
  startsAt: number;
  match: SavedAniListMatch;
}

/** Specials are spread over many entries, so each one is saved as `<title>:0@<number>`. */
export function isSpecialsKey(key: string): boolean {
  return key.endsWith(':0');
}

export function partKey(key: string, startsAt: number): string {
  return `${key}@${startsAt}`;
}

/** The saved entries of a season, in order. */
export function listSavedParts(
  matches: Record<string, SavedAniListMatch>,
  key: string,
  legacyKey: string | undefined
): SavedPart[] {
  const card = readCardKey(key);
  if (card) return [{ key, startsAt: 1, match: matchOfCard(matches, card) }];
  const firstKey = matches[key] || !legacyKey ? key : legacyKey;
  return Object.entries(matches)
    .filter(([k]) => k === firstKey || k.startsWith(`${key}@`))
    .map(([k, match]) => ({ key: k, startsAt: match.startsAt ?? 1, match }))
    .sort((a, b) => a.startsAt - b.startsAt);
}

/** The saved entry that covers an episode. */
export function findSavedPart(
  matches: Record<string, SavedAniListMatch>,
  key: string,
  legacyKey: string | undefined,
  episode: number
): SavedPart | undefined {
  if (isSpecialsKey(key)) {
    const own = partKey(key, episode);
    const match = matches[own];
    return match && { key: own, startsAt: match.startsAt ?? 1, match };
  }
  const parts = listSavedParts(matches, key, legacyKey);
  // An episode before the first part, like episode 0, still belongs to it
  return parts.filter((p) => p.startsAt <= episode).at(-1) ?? parts[0];
}

/** The library episode an entry begins with. Some seasons keep counting after the one before. */
export function firstEpisodeOf(media: AniListMedia, seasonStartsAt: number): number {
  return media.episodes && media.episodes < seasonStartsAt ? seasonStartsAt : 1;
}
