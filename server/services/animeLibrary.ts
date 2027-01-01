import type { AnimeFactsStore } from '../store/animeFactsStore.js';
import { sleep } from '../utils/sleep.js';
import type { CardPlace } from './anilistCards.js';
import type { AniListHistory } from './anilistHistory.js';
import type { LibraryEpisode, ListEntry } from './anilistLibraryMatch.js';
import {
  type AnimeCards,
  cardIdOf,
  type CardParts,
  describeEntry,
  type SeriesInput,
} from './animeCards.js';
import type { AnimeFamily } from './animeFamily.js';
import type { AnimeIds } from './animeIds.js';
import type { AnimeLinks } from './animeLinks.js';
import type { AnimeRecommendations } from './animeRecommendations.js';
import { type CardRelease, listReleases } from './animeReleases.js';
import type { JellyfinItemDto, WatchThresholds } from './jellyfinClient.js';
import type { JoinedSeasons } from './joinedSeasons.js';
import type { KnownEpisode } from './missingEpisodes.js';
import { sumGB } from './seriesSize.js';
import { titleWatchState, type WatchState } from './watchState.js';

/** Where the cards of a kind of anime come from. */
export const ANIME_SOURCES = ['anilist', 'tmdb'] as const;
export type AnimeSource = (typeof ANIME_SOURCES)[number];

export interface AnimeSources {
  animeSeries: AnimeSource;
  animeMovies: AnimeSource;
}

const NO_SERIES: JellyfinItemDto = { Id: '', Name: '', Type: 'Series' };
const MAIN_FORMATS = new Set(['TV', 'ONA', 'TV_SHORT']);

/** The fields of a library item that are read here. All others are passed on. */
interface ListItem {
  id: string;
  entryId?: number;
  tmdbId: number;
  category: string;
  format: string;
  libraryStatus: string;
  title: string;
  poster: string;
  backdrop: string;
  artworkBytes?: number;
  jellyfinId?: string;
  lastPlayedAt?: string;
  shelved?: boolean;
}

export interface AnimeLibraryDeps {
  ids: Pick<AnimeIds, 'load' | 'listEntries' | 'findTvdb'>;
  links: Pick<AnimeLinks, 'get' | 'listOwn' | 'find'>;
  facts: Pick<AnimeFactsStore, 'get' | 'refresh'>;
  cards: AnimeCards;
  history: Pick<AniListHistory, 'createEntryFinder'>;
  recommendations: Pick<AnimeRecommendations, 'list'>;
  family: Pick<AnimeFamily, 'find'>;
  getSources: () => AnimeSources;
  /** Pictures that were chosen for a card. */
  getArtwork?: (entryId: number) => OwnArtwork;
  /** What a user took out of Continue Watching, and when. */
  getLeftTitles?: (userId: string) => Record<string, string>;
}

interface OwnArtwork {
  poster?: string;
  backdrop?: string;
  artworkBytes: number;
}

/** An entry the way Discover shows any title. */
type EntryItem = ReturnType<typeof describeEntry> & { id: string; entryId: number; tmdbId: number; format: string };

export interface RelatedEntry {
  /** How AniList calls it, like `SIDE_STORY`, or `SAME_SERIES` for what is further away. */
  relation: string;
  item: EntryItem;
}

/** What comes next of a part of the series that has no card in the library. */
type PartRelease = CardRelease & { entryId: number; title: string; poster: string };

export type SeriesOf = Omit<SeriesInput, 'getEntry'>;

/** Turns the anime of the library into cards, one for each AniList entry. */
export class AnimeLibrary {
  /** The entries every user saw last in the library. */
  private readonly shown = new Map<string, number[]>();

  constructor(private readonly deps: AnimeLibraryDeps) {}

  /** Whether titles of this kind have a card for each AniList entry. */
  usesAniList(format: string): boolean {
    const { animeSeries, animeMovies } = this.deps.getSources();
    if (format === 'anime-series') return animeSeries === 'anilist';
    return format === 'anime-movie' && animeMovies === 'anilist';
  }

  /** Every entry of a title, those that an admin or a rule linked too. */
  private listEntries(key: string): number[] {
    const listed = this.deps.ids.listEntries(key).filter((id) => this.deps.links.get(id)?.key === key);
    return [...new Set([...listed, ...this.deps.links.listOwn(key)])];
  }

  /** The entry a title begins with, for what was saved before there were cards. */
  private findFirst(key: string): number | undefined {
    const known = this.listEntries(key).flatMap((id) => this.deps.facts.get(id) ?? []);
    const main = known.filter(({ format }) => MAIN_FORMATS.has(format));
    const [first] = (main.length > 0 ? main : known).sort((a, b) =>
      (a.startDate || '9999').localeCompare(b.startDate || '9999')
    );
    return first?.id;
  }

  /** `inputs` has the files of every installed series, by the id of its item. */
  async split<Item extends ListItem>(
    userId: string,
    items: Item[],
    inputs: Map<string, SeriesOf>,
    waitMs: number
  ): Promise<Item[]> {
    const anime = items.filter((item) => this.usesAniList(item.format));
    if (anime.length === 0) return items;
    await this.deps.ids.load();
    const wanted = anime.flatMap((item) => {
      const input = inputs.get(item.id);
      // The other parts are asked for too, since what comes next of them is on the schedule
      const all = item.tmdbId > 0 ? this.listEntries(this.keyOf(item)) : [];
      return [...(input ? this.deps.cards.listInstalled(input) : []), ...(item.entryId ? [item.entryId] : []), ...all];
    });
    await Promise.race([Promise.all([this.deps.facts.refresh(wanted), this.findMissingLinks(anime)]), sleep(waitMs)]);
    const getEntry = this.deps.history.createEntryFinder(userId);
    const cards = items.flatMap((item): Item[] => {
      if (!this.usesAniList(item.format)) return [item];
      const input = inputs.get(item.id);
      return input ? this.splitSeries(item, { ...input, getEntry }) : [this.toCard(item, getEntry)];
    });
    // What was saved before is the card with the files now
    const installed = new Set(cards.filter((c) => c.libraryStatus === 'ready').map(({ id }) => id));
    const shown = new Set<string>();
    const own = cards.filter(({ id, libraryStatus }) => {
      if (shown.has(id) || (libraryStatus !== 'ready' && installed.has(id))) return false;
      return Boolean(shown.add(id));
    });
    this.shown.set(userId, own.flatMap(({ entryId }) => entryId ?? []));
    const left = this.deps.getLeftTitles?.(userId) ?? {};
    const partsUpcoming = this.listPartReleases(own);
    return own.map((item) => {
      if (!item.entryId) return item;
      const shelved = isShelved(item, getEntry(item.entryId), left);
      return { ...this.withChosenArtwork(item), shelved, partsUpcoming: partsUpcoming.get(item.id) };
    });
  }

  /** A new one that was saved before the other sites had it. Nothing of it can be downloaded without. */
  private async findMissingLinks(items: ListItem[]): Promise<void> {
    const { links } = this.deps;
    for (const { entryId, tmdbId } of items) {
      if (entryId && tmdbId <= 0 && !links.get(entryId)) await links.find(entryId).catch(() => null);
    }
  }

  /** By the first card of each series. A coming season or special would be nowhere otherwise. */
  private listPartReleases(cards: ListItem[]): Map<string, PartRelease[]> {
    const own = new Set(cards.map(({ entryId }) => entryId));
    const byCard = new Map<string, PartRelease[]>();
    const done = new Set<string>();
    for (const card of cards) {
      const key = this.keyOf(card);
      if (!card.entryId || card.tmdbId <= 0 || card.format !== 'anime-series' || done.has(key)) continue;
      done.add(key);
      const others = this.listEntries(key).filter((id) => !own.has(id));
      const releases = others.flatMap((entryId) => {
        const facts = this.deps.facts.get(entryId);
        if (!facts) return [];
        const { title, poster } = facts;
        return listReleases(facts).map((release) => ({ ...release, entryId, title, poster }));
      });
      if (releases.length > 0) byCard.set(card.id, releases);
    }
    return byCard;
  }

  /** What Discover leaves out. The app itself leaves out the rest until the library was read. */
  listShown = (userId: string): number[] => this.shown.get(userId) ?? [];

  private keyOf = ({ format, tmdbId }: Pick<ListItem, 'format' | 'tmdbId'>) =>
    `${format === 'anime-movie' ? 'movie' : 'tv'}:${tmdbId}`;

  /** A movie, or a title without files. */
  private toCard<Item extends ListItem>(
    item: Item,
    getEntry: ReturnType<AniListHistory['createEntryFinder']>
  ): Item {
    const id = item.entryId ?? (item.tmdbId > 0 ? this.findFirst(this.keyOf(item)) : undefined);
    const facts = id ? this.deps.facts.get(id) : undefined;
    if (!id || !facts) return item;
    const entry = getEntry(id);
    const tmdbId = item.tmdbId || Number(this.deps.links.get(id)?.key.split(':')[1] ?? 0);
    const joined =
      item.format === 'anime-series' && tmdbId > 0
        ? this.deps.cards.readPlannedNumbers(id, { tmdb: tmdbId, tvdb: this.deps.ids.findTvdb(`tv:${tmdbId}`) })
        : undefined;
    return {
      ...item,
      ...withOwnArtwork(item, describeEntry(facts)),
      id: cardIdOf(id),
      entryId: id,
      tmdbId,
      ...(item.format === 'anime-series'
        ? { episodesCount: facts.episodes, seasonsCount: 1, joined, runtimeMin: facts.runtimeMin ?? 0, upcoming: listReleases(facts) }
        : {}),
      listStatuses: entry ? [entry.status] : undefined,
    };
  }

  private withChosenArtwork<Item extends ListItem>(item: Item): Item {
    const own = item.format === 'anime-series' && item.entryId ? this.deps.getArtwork?.(item.entryId) : undefined;
    if (!own?.artworkBytes) return item;
    const { poster = item.poster, backdrop = item.backdrop } = own;
    return { ...item, poster, backdrop, artworkBytes: own.artworkBytes };
  }

  private splitSeries<Item extends ListItem>(item: Item, input: SeriesInput): Item[] {
    const split = this.deps.cards.split(input);
    if (!split) return [item];
    const inOrder = [...split.cards].sort((a, b) => a.facts.startDate.localeCompare(b.facts.startDate));
    const cards = inOrder.map(
      ({ fields }, i): Item => ({
        ...item,
        ...(i === 0 ? withOwnArtwork(item, fields) : { ...fields, artworkBytes: undefined }),
      })
    );
    return split.rest.length > 0 ? [...cards, withFilesOf(item, split.rest, input.thresholds)] : cards;
  }

  /** Which card every episode is on, or null when this title has none. */
  place = (item: JellyfinItemDto, episodes: LibraryEpisode[]): CardPlace[] | null => {
    if (!this.usesAniList(item.Type === 'Movie' ? 'anime-movie' : 'anime-series')) return null;
    return this.placeAny(item, episodes);
  };

  private placeAny(item: JellyfinItemDto, episodes: LibraryEpisode[]): CardPlace[] | null {
    if (item.Type !== 'Movie') return this.deps.cards.place(item, episodes);
    const entryId = this.findFirst(movieKeyOf(item));
    return entryId ? episodes.map((episode) => ({ entryId, own: 1, episode })) : null;
  }

  /** The same for a library that has no cards yet. */
  async findPlaces(item: JellyfinItemDto, episodes: LibraryEpisode[]): Promise<CardPlace[]> {
    await this.deps.ids.load();
    if (item.Type === 'Movie') await this.deps.facts.refresh(this.listEntries(movieKeyOf(item)));
    return this.placeAny(item, episodes) ?? [];
  }

  /** The ids of a series that is not installed. */
  findIds(tmdbId: number): Record<string, string> {
    const tvdbId = this.deps.ids.findTvdb(`tv:${tmdbId}`);
    return { Tmdb: String(tmdbId), ...(tvdbId ? { Tvdb: String(tvdbId) } : {}) };
  }

  /** Nothing while AniList did not say yet what an entry is. */
  private toItem(id: number): EntryItem[] {
    const facts = this.deps.facts.get(id);
    if (!facts) return [];
    const [type, tmdbId = 0] = this.deps.links.get(id)?.key.split(':') ?? [];
    const isMovie = type ? type === 'movie' : facts.format === 'MOVIE';
    const own = {
      ...describeEntry(facts),
      id: cardIdOf(id),
      entryId: id,
      tmdbId: Number(tmdbId),
      category: 'anime',
      format: isMovie ? 'anime-movie' : 'anime-series',
      runtimeMin: facts.runtimeMin ?? 0,
      episodesCount: isMovie ? undefined : facts.episodes,
      libraryStatus: 'discover',
      inWatchlist: false,
      cast: [],
    };
    return [own];
  }

  /** The whole series and what else AniList links to an entry, in the order it came out. */
  async listRelated(id: number): Promise<RelatedEntry[]> {
    const { facts, family } = this.deps;
    const all = await family.find(id);
    const direct = facts.get(id)?.relations ?? [];
    await facts.refresh(direct.map((relation) => relation.id));
    const near = new Set([id, ...direct.map((relation) => relation.id)]);
    const relations = [...direct, ...all.filter((other) => !near.has(other)).map((other) => ({ id: other, type: 'SAME_SERIES' }))];
    const startOf = ({ item }: RelatedEntry) => facts.get(item.entryId)?.startDate || '9999';
    return relations
      .flatMap(({ id: other, type }) => this.toItem(other).map((item) => ({ relation: type, item })))
      .sort((a, b) => startOf(a).localeCompare(startOf(b)));
  }

  /** What people recommend, without what is related already. */
  async listRecommended(id: number): Promise<{ key: string; item: EntryItem }[]> {
    const { facts, family, recommendations } = this.deps;
    const [found, all] = await Promise.all([recommendations.list(id), family.find(id)]);
    const related = new Set([...all, ...(facts.get(id)?.relations ?? []).map((relation) => relation.id)]);
    const wanted = found.filter((other) => !related.has(other));
    await facts.refresh(wanted);
    return wanted.flatMap((other) => this.toItem(other)).map((item) => ({ key: `al:${item.entryId}`, item }));
  }

  /** The files of a series that no card shows, or null when it has no cards. */
  findRest(input: SeriesInput): JellyfinItemDto[] | null {
    if (!this.usesAniList('anime-series')) return null;
    return this.deps.cards.split(input)?.rest ?? null;
  }

  /** How far every card of a series was watched, and what else is installed of it. */
  readStates(userId: string, input: SeriesOf): { id: string; state: WatchState }[] | null {
    if (!this.usesAniList('anime-series')) return null;
    const getEntry = this.deps.history.createEntryFinder(userId);
    const split = this.deps.cards.split({ ...input, getEntry });
    if (!split) return null;
    const cards = split.cards.map(({ id, state }) => ({ id: cardIdOf(id), state }));
    if (split.rest.length === 0) return cards;
    const state = titleWatchState(NO_SERIES, split.rest, input.thresholds);
    return [...cards, { id: `jf-${input.series.Id}`, state }];
  }

  /** For what is only known by its Jellyfin series. */
  createStateReader = (userId: string, getEpisodes: (tmdbId: number) => KnownEpisode[] | undefined) =>
    (input: Omit<SeriesOf, 'known'>) => {
      const known = getEpisodes(Number(input.series.ProviderIds?.Tmdb || 0)) ?? [];
      return this.readStates(userId, { ...input, known });
    };

  /** Planned numbering for an AniList-mode download before or without library hydration. */
  readJoined(t: { entryId?: number; tmdbId: number; format: string; season: number | null; episodes?: number[] }): JoinedSeasons | undefined {
    if (!this.usesAniList(t.format) || t.format !== 'anime-series' || t.tmdbId <= 0) return undefined;
    const ids = { tmdb: t.tmdbId, tvdb: this.deps.ids.findTvdb(`tv:${t.tmdbId}`) };
    const id = t.entryId ?? (t.season !== null && t.episodes?.length ? this.deps.cards.findOwner(ids, t.season, t.episodes) : undefined);
    return id ? this.deps.cards.readPlannedNumbers(id, ids) : undefined;
  }

  /** Everything about one card. */
  async open(userId: string, id: number, input: SeriesOf): Promise<CardParts | null> {
    await this.deps.ids.load();
    return this.deps.cards.open(id, { ...input, getEntry: this.deps.history.createEntryFinder(userId) });
  }
}

const movieKeyOf = (item: JellyfinItemDto) => `movie:${Number(item.ProviderIds?.Tmdb || 0)}`;

/** Paused, dropped or taken out of Continue Watching, and not played since. */
function isShelved(
  { id, jellyfinId, lastPlayedAt }: ListItem,
  entry: ListEntry | undefined,
  left: Record<string, string>
): true | undefined {
  const timeOf = (date?: string) => Date.parse(date || '') || 0;
  const since = Math.max(timeOf(entry?.shelvedAt), timeOf(left[id]), timeOf(left[jellyfinId ?? '']));
  return (since > 0 && timeOf(lastPlayedAt) <= since) || undefined;
}

/** Pictures that somebody chose for the series stay with its first card. */
function withOwnArtwork<Fields extends { poster: string; backdrop: string }>(item: ListItem, fields: Fields): Fields {
  if (!item.artworkBytes) return fields;
  const isOwn = (url: string) => url.includes('/custom-artwork/');
  return {
    ...fields,
    poster: isOwn(item.poster) ? item.poster : fields.poster,
    backdrop: isOwn(item.backdrop) ? item.backdrop : fields.backdrop,
  };
}

function withFilesOf<Item extends ListItem>(
  item: Item,
  files: JellyfinItemDto[],
  thresholds?: WatchThresholds
): Item {
  const state = titleWatchState(NO_SERIES, files, thresholds);
  return {
    ...item,
    isRest: true,
    installedEpisodes: files.length,
    sizeGB: sumGB(files),
    upcoming: undefined,
    newSeason: undefined,
    watched: undefined,
    resumeMinutes: undefined,
    resumeRuntimeMin: undefined,
    resumeSeason: undefined,
    resumeEpisode: undefined,
    nextMissing: undefined,
    lastPlayedAt: undefined,
    ...state,
  };
}
