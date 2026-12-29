import { copyData } from '../store/jsonFile.js';
import type { UserProfileStore } from '../store/userProfileStore.js';
import type { SavedAniListMatch } from '../types.js';
import { type CardPlace, cardKeyOf } from './anilistCards.js';
import { toTitle } from './anilistHistory.js';
import type { LibraryTitle } from './anilistLibraryMatch.js';
import { findSavedPart } from './anilistParts.js';
import type { AnimeFollower } from './animeFollower.js';
import type { AnimeIds } from './animeIds.js';
import type { AnimeLibrary, AnimeSources } from './animeLibrary.js';
import type { JellyfinClient } from './jellyfinClient.js';
import { loadAnimeLibraries } from './libraryLoader.js';
import type { LibraryUse } from './mediaLibraries.js';

interface AnimeMoveDeps {
  dataDir: string;
  jellyfin: JellyfinClient;
  ids: Pick<AnimeIds, 'listEntries'>;
  library: Pick<AnimeLibrary, 'findPlaces'>;
  follower: Pick<AnimeFollower, 'leaveSeasons'>;
  profiles: Pick<UserProfileStore, 'listUserIds' | 'getAniListMatches' | 'setAniListMatches'>;
  getSources: () => AnimeSources;
  getLibraryUses: () => Record<string, LibraryUse>;
}

interface PlacedTitle {
  title: LibraryTitle;
  /** Every entry of it, those without files too. */
  entries: number[];
  places: CardPlace[];
}

/**
 * What a user chose for a season also counts for the card with those episodes: another entry, or
 * not to sync. An entry that is a card of the title itself is where its episodes are already.
 */
export function carryChoices(
  matches: Record<string, SavedAniListMatch>,
  { title, entries, places }: PlacedTitle
): Record<string, SavedAniListMatch> {
  const carried: Record<string, SavedAniListMatch> = {};
  const inOrder = [...places].sort((a, b) => a.own - b.own);
  const known = new Set([...entries, ...places.map(({ entryId }) => entryId)]);
  const seen = new Set<number>();
  for (const { entryId, episode } of inOrder) {
    const key = cardKeyOf(entryId);
    if (seen.has(entryId) || matches[key]) continue;
    seen.add(entryId);
    const keyFor = (id: string) => `${id}:${episode.season}`;
    const match = findSavedPart(matches, keyFor(title.key), keyFor(title.id), episode.number)?.match;
    const isChosen = match && (match.mediaId === null || (match.confirmed && !known.has(match.mediaId)));
    if (!isChosen) continue;
    const { startsAt: _, ...choice } = match;
    carried[key] = { ...choice, season: 1 };
  }
  return carried;
}

/** Everything that has to be done before anime gets a card for each AniList entry. */
export class AnimeMove {
  constructor(private readonly deps: AnimeMoveDeps) {}

  /**
   * For the settings an admin is about to save. It adds to what is saved and changes nothing of
   * it, so the way back is only the setting. Throws when something cannot be reached.
   */
  prepare = async (
    user: { userId: string; jellyfinToken: string },
    next: { [K in keyof AnimeSources]?: unknown }
  ): Promise<void> => {
    const { dataDir, follower, getSources } = this.deps;
    const now = getSources();
    const turnsOn = (key: keyof AnimeSources) => next[key] === 'anilist' && now[key] !== 'anilist';
    const wants = { series: turnsOn('animeSeries'), movies: turnsOn('animeMovies') };
    if (!wants.series && !wants.movies) return;
    const all = await this.readTitles(user);
    const titles = all.filter(({ title }) => (title.isMovie ? wants.movies : wants.series));
    copyData(dataDir);
    if (wants.series) await follower.leaveSeasons();
    this.carry(titles);
  };

  private async readTitles(user: { userId: string; jellyfinToken: string }): Promise<PlacedTitle[]> {
    const { jellyfin, ids, library, getLibraryUses } = this.deps;
    const libraries = await loadAnimeLibraries(jellyfin, user, getLibraryUses());
    const read = libraries.flatMap(({ items, episodesBySeries }) =>
      items.map(async (item) => {
        const title = toTitle(item, episodesBySeries.get(item.Id) ?? [], true);
        const key = `${title.isMovie ? 'movie' : 'tv'}:${item.ProviderIds?.Tmdb ?? 0}`;
        const places = await library.findPlaces(item, title.episodes);
        return { title, entries: ids.listEntries(key), places };
      })
    );
    return Promise.all(read);
  }

  private carry(titles: PlacedTitle[]): void {
    const { profiles } = this.deps;
    for (const userId of profiles.listUserIds()) {
      const matches = profiles.getAniListMatches(userId);
      const carried = Object.assign({}, ...titles.map((title) => carryChoices(matches, title)));
      if (Object.keys(carried).length > 0) profiles.setAniListMatches(userId, carried);
    }
  }
}
