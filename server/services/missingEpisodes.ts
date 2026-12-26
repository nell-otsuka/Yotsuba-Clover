import type { AniListHistory } from './anilistHistory.js';
import type { JellyfinItemDto } from './jellyfinClient.js';

/** An episode TMDB knows. Specials are left out. */
export interface KnownEpisode {
  season: number;
  number: number;
  airDate?: string;
}

/** An episode that is not installed. */
export interface MissingEpisode extends KnownEpisode {
  /** When it was seen according to AniList (ISO time). */
  seenAt?: string;
}

/** Sources disagree by days about a date, but not by a month. */
const SAME_EPISODE_MS = 30 * 86_400_000;

export const episodeKey = (season: number, number: number) => `${season}:${number}`;

function isSameEpisode(known: KnownEpisode, item: JellyfinItemDto): boolean {
  const days = Math.abs(Date.parse(known.airDate || '') - Date.parse(item.PremiereDate || ''));
  return !(days > SAME_EPISODE_MS);
}

/**
 * The known episodes without a file, or undefined when nothing is known, or when the files are
 * divided into seasons in another way than TMDB does. The same number is another episode then.
 */
export function listMissing(
  known: KnownEpisode[] | undefined,
  installed: JellyfinItemDto[]
): KnownEpisode[] | undefined {
  if (!known) return undefined;
  const missing = new Map(known.map((ep) => [episodeKey(ep.season, ep.number), ep]));
  const places = new Map(missing);
  for (const item of installed) {
    const season = item.ParentIndexNumber ?? 1;
    if (item.LocationType === 'Virtual' || season === 0 || !item.IndexNumber) continue;
    const first = places.get(episodeKey(season, item.IndexNumber));
    if (!first || !isSameEpisode(first, item)) return undefined;
    const last = Math.max(item.IndexNumber, item.IndexNumberEnd ?? 0);
    for (let n = item.IndexNumber; n <= last; n += 1) missing.delete(episodeKey(season, n));
  }
  return [...missing.values()];
}

/** What is not installed of the series in the library, and what a user has seen of that. */
export class MissingEpisodes {
  constructor(
    private readonly facts: { getEpisodes: (tmdbId: number) => KnownEpisode[] | undefined },
    private readonly history: Pick<AniListHistory, 'getSeenElsewhere'>
  ) {}

  list(userId: string, series: JellyfinItemDto, installed: JellyfinItemDto[]): MissingEpisode[] {
    const tmdbId = Number(series.ProviderIds?.Tmdb || 0);
    if (series.Type !== 'Series' || tmdbId <= 0) return [];
    const seen = this.history.getSeenElsewhere(userId, `tmdb-tv-${tmdbId}`);
    const missing = listMissing(this.facts.getEpisodes(tmdbId), installed) ?? [];
    return missing.map((ep) => ({ ...ep, seenAt: seen?.get(episodeKey(ep.season, ep.number)) }));
  }
}
