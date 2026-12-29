import type { AnimeFactsStore } from '../store/animeFactsStore.js';
import { sleep } from '../utils/sleep.js';
import type { AniListHistory } from './anilistHistory.js';
import {
  type AnimeCards,
  cardIdOf,
  type CardParts,
  describeEntry,
  type SeriesInput,
} from './animeCards.js';
import type { AnimeIds } from './animeIds.js';
import type { AnimeLinks } from './animeLinks.js';
import type { JellyfinItemDto, WatchThresholds } from './jellyfinClient.js';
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
}

export interface AnimeLibraryDeps {
  ids: Pick<AnimeIds, 'load' | 'listEntries' | 'findTvdb'>;
  links: Pick<AnimeLinks, 'get' | 'listOwn'>;
  facts: Pick<AnimeFactsStore, 'get' | 'refresh'>;
  cards: AnimeCards;
  history: Pick<AniListHistory, 'createEntryFinder'>;
  getSources: () => AnimeSources;
}

export interface RelatedEntry {
  entryId: number;
  /** How AniList calls it, like `SIDE_STORY`. */
  relation: string;
  title: string;
  startDate: string;
  poster: string;
  format: string;
}

export type SeriesOf = Omit<SeriesInput, 'getEntry'>;

/** Turns the anime of the library into cards, one for each AniList entry. */
export class AnimeLibrary {
  constructor(private readonly deps: AnimeLibraryDeps) {}

  private usesAniList(format: string): boolean {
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
    const own = items.filter((item) => this.usesAniList(item.format));
    if (own.length === 0) return items;
    await this.deps.ids.load();
    const wanted = own.flatMap((item) => {
      const input = inputs.get(item.id);
      if (input) return this.deps.cards.listInstalled(input);
      return item.entryId ?? this.listEntries(this.keyOf(item));
    });
    await Promise.race([this.deps.facts.refresh(wanted), sleep(waitMs)]);
    const getEntry = this.deps.history.createEntryFinder(userId);
    const cards = items.flatMap((item): Item[] => {
      if (!this.usesAniList(item.format)) return [item];
      const input = inputs.get(item.id);
      return input ? this.splitSeries(item, { ...input, getEntry }) : [this.toCard(item, getEntry)];
    });
    // What was saved before is the card with the files now
    const installed = new Set(cards.filter((c) => c.libraryStatus === 'ready').map(({ id }) => id));
    const shown = new Set<string>();
    return cards.filter(({ id, libraryStatus }) => {
      if (shown.has(id) || (libraryStatus !== 'ready' && installed.has(id))) return false;
      return Boolean(shown.add(id));
    });
  }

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
    return {
      ...item,
      ...withOwnArtwork(item, describeEntry(facts)),
      id: cardIdOf(id),
      entryId: id,
      ...(item.format === 'anime-series'
        ? { episodesCount: facts.episodes, seasonsCount: 1, runtimeMin: facts.runtimeMin ?? 0 }
        : {}),
      listStatuses: entry ? [entry.status] : undefined,
    };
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

  /** The ids of a series that is not installed. */
  findIds(tmdbId: number): Record<string, string> {
    const tvdbId = this.deps.ids.findTvdb(`tv:${tmdbId}`);
    return { Tmdb: String(tmdbId), ...(tvdbId ? { Tvdb: String(tvdbId) } : {}) };
  }

  /** What AniList links directly, in the order it came out. */
  async listRelated(id: number): Promise<RelatedEntry[]> {
    const { facts } = this.deps;
    const relations = facts.get(id)?.relations ?? [];
    await facts.refresh(relations.map((relation) => relation.id));
    return relations
      .flatMap(({ id: other, type }) => {
        const found = facts.get(other);
        if (!found) return [];
        const { title, startDate, poster, format } = found;
        return [{ entryId: other, relation: type, title, startDate, poster, format }];
      })
      .sort((a, b) => (a.startDate || '9999').localeCompare(b.startDate || '9999'));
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

  /** Everything about one card. */
  async open(userId: string, id: number, input: SeriesOf): Promise<CardParts | null> {
    await this.deps.ids.load();
    return this.deps.cards.open(id, { ...input, getEntry: this.deps.history.createEntryFinder(userId) });
  }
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
