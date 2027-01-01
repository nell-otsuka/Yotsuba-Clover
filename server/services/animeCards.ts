import type { AnimeFacts, AnimeFactsStore } from '../store/animeFactsStore.js';
import { TICKS_PER_MINUTE } from '../utils/ticks.js';
import { expandPlaceSpans, fillCardEpisodes } from './animeCardEpisodes.js';
import { type CardEpisode, type DividedCard, type DividedSeries, divideSeries, placeBest } from './animeDivider.js';
import type { ListSite } from './animeList.js';
import { listReleases } from './animeReleases.js';
import type { AnimeSeries, SeriesIds } from './animeSeries.js';
import { type CardPlace, cardTitleOf } from './anilistCards.js';
import type { LibraryEpisode, ListEntry } from './anilistLibraryMatch.js';
import type { JellyfinItemDto, WatchThresholds } from './jellyfinClient.js';
import type { JoinedSeasons } from './joinedSeasons.js';
import type { KnownEpisode, MissingEpisode } from './missingEpisodes.js';
import type { TmdbDetailEpisodeDto } from './seerrTypes.js';
import { sumGB } from './seriesSize.js';
import { type RewatchView, titleWatchState, type WatchState } from './watchState.js';

/** One card for each AniList entry, made from what a series has. */

const STATUS_NAMES: Record<string, string> = {
  RELEASING: 'Releasing',
  FINISHED: 'Finished',
  NOT_YET_RELEASED: 'Upcoming',
  CANCELLED: 'Canceled',
  HIATUS: 'On Hiatus',
};

export interface CardFile extends KnownEpisode {
  item: JellyfinItemDto;
}

export type CardEpisodeOf = Episode;
type Card = DividedCard<CardFile, KnownEpisode>;
type Episode = CardEpisode<CardFile, KnownEpisode>;

export const cardIdOf = cardTitleOf;

/** The entry of a card, or null for any other title. */
export function readCardId(itemId: string): number | null {
  const id = Number(/^al-([1-9]\d{0,9})$/.exec(itemId)?.[1]);
  return id || null;
}

const idsOf = ({ ProviderIds }: Pick<JellyfinItemDto, 'ProviderIds'>) => ({
  tvdb: Number(ProviderIds?.Tvdb || 0),
  tmdb: Number(ProviderIds?.Tmdb || 0),
});

/** A file can hold several episodes. The first one stands for it. */
const toFiles = (items: JellyfinItemDto[]): CardFile[] =>
  items.flatMap((item) =>
    item.LocationType === 'Virtual' || item.IndexNumber === undefined
      ? []
      : [{
          season: item.ParentIndexNumber ?? 1,
          number: item.IndexNumber,
          airDate: item.PremiereDate?.slice(0, 10),
          item,
        }]
  );

/** What the app needs to show the numbers of AniList for the real ones. */
export function readNumbers(episodes: Pick<Episode, 'season' | 'number' | 'own' | 'unlisted'>[]): JoinedSeasons {
  const seasons = new Map<number, Pick<Episode, 'number' | 'own'>[]>();
  for (const episode of episodes) {
    if (episode.unlisted) continue;
    seasons.set(episode.season, [...(seasons.get(episode.season) ?? []), episode]);
  }
  return Object.fromEntries(
    [...seasons].map(([season, own]) => {
      const [first] = own;
      const from = first.own - first.number + 1;
      const isEven = own.every((ep) => ep.own - ep.number + 1 === from);
      const startsAtOne = Math.min(...own.map((ep) => ep.number)) === 1;
      const to = Math.max(...own.map((ep) => ep.own));
      const numbers = Object.fromEntries(own.map((ep) => [ep.number, ep.own]));
      // Keep explicit mappings for season 0 and mid-season starts so negative offsets never leak
      return [season, isEven && startsAtOne && season > 0 ? { from, to } : { from, to, numbers }];
    })
  );
}

/** What AniList says about a title, the way the app shows any title. */
export function describeEntry(facts: AnimeFacts) {
  return {
    title: facts.title,
    originalTitle: facts.native,
    year: facts.startDate.slice(0, 4),
    releaseDate: facts.startDate.length === 10 ? facts.startDate : '',
    rating: facts.rating,
    ratingVotes: undefined,
    overview: facts.overview,
    genres: facts.genres,
    releaseStatus: STATUS_NAMES[facts.status] ?? '',
    studio: facts.studios[0] ?? '',
    studios: facts.studios,
    poster: facts.poster,
    backdrop: facts.backdrop,
  };
}

/** The numbers on AniList that are installed. One file can have several. */
const listHeld = (episodes: Episode[]) =>
  new Set(
    episodes.flatMap(({ file, own, number, lastOwn }) => {
      if (!file) return [];
      const more = Math.max(0, (file.item.IndexNumberEnd ?? 0) - number);
      const end = Math.max(lastOwn ?? own, own + more);
      return Array.from({ length: end - own + 1 }, (_, i) => own + i);
    })
  );

/** Counted from 1 like AniList, so that the start of the next season is not the end of this one. */
function readWatchState(
  series: JellyfinItemDto,
  { id, episodes, specials }: Card,
  entry: ListEntry | undefined,
  options: { thresholds?: WatchThresholds; rewatch?: RewatchView }
): WatchState {
  const renumber = ({ file, own }: Episode) => ({
    ...file!.item,
    ParentIndexNumber: 1,
    IndexNumber: own,
    IndexNumberEnd: file!.item.IndexNumberEnd && own + file!.item.IndexNumberEnd - file!.number,
  });
  const items = episodes.filter((ep) => ep.file).map(renumber);
  const extras = specials.flatMap(({ file }) => file?.item ?? []);
  const held = listHeld(episodes);
  const missing = episodes
    .filter((ep) => !held.has(ep.own) && (!ep.unlisted || (entry && ep.own <= entry.progress)))
    .map((ep): MissingEpisode => ({
      season: 1,
      number: ep.own,
      airDate: ep.unlisted ? undefined : ep.known?.airDate,
      seenAt: entry && ep.own <= entry.progress ? entry.seenAt : undefined,
    }));
  const seasons = new Set(episodes.filter((ep) => !ep.unlisted).map((ep) => ep.season));
  const again = options.rewatch;
  const startedAt = again?.cards ? again.cards[id] : again?.seasons.some((s) => seasons.has(s)) && again.sortedAt;
  const rewatch = startedAt ? { seasons: [1], sortedAt: startedAt } : undefined;
  const state = titleWatchState(
    { ...series, UserData: undefined }, [...items, ...extras], options.thresholds, rewatch, missing
  );
  const realOf = (own?: number) => episodes.find((ep) => !ep.unlisted && ep.own === own);
  const isSpecial = state.resumeSeason === 0;
  const resumed = isSpecial ? undefined : realOf(state.resumeEpisode);
  const next = realOf(state.nextMissing?.episode);
  return {
    ...state,
    ...(resumed ? { resumeSeason: resumed.season, resumeEpisode: resumed.number } : {}),
    ...(next ? { nextMissing: { season: next.season, episode: next.number } } : {}),
    ...(rewatch ? { rewatch: { seasons: [...seasons] } } : {}),
  };
}

export interface SeriesInput {
  series: JellyfinItemDto;
  files: JellyfinItemDto[];
  /** Everything TMDB knows, specials too. */
  known: KnownEpisode[];
  thresholds?: WatchThresholds;
  rewatch?: RewatchView;
  getEntry?: (id: number) => ListEntry | undefined;
}

export interface CardParts {
  id: number;
  facts: AnimeFacts;
  /** What the card has instead of the fields of its series. */
  fields: ReturnType<typeof describeCard>;
  episodes: Episode[];
  specials: Episode[];
  /** On the list of the user. */
  progress: number;
  state: WatchState;
}

function describeCard(input: SeriesInput, card: Card, facts: AnimeFacts, state: WatchState) {
  const { getEntry } = input;
  const { id, episodes, specials } = card;
  const entry = getEntry?.(id);
  const files = [...episodes, ...specials].flatMap(({ file }) => file?.item ?? []);
  const ticks = files.find((item) => item.RunTimeTicks)?.RunTimeTicks ?? 0;
  const held = listHeld(episodes);
  const upcoming = listReleases(facts, (episode) => held.has(episode));
  const maxOwn = episodes.reduce((max, ep) => Math.max(max, ep.lastOwn ?? ep.own), 0);
  return {
    ...describeEntry(facts),
    id: cardIdOf(id),
    entryId: id,
    runtimeMin: facts.runtimeMin ?? Math.round(ticks / TICKS_PER_MINUTE),
    episodesCount: facts.episodes ?? (maxOwn || episodes.length),
    seasonsCount: 1,
    joined: readNumbers(episodes),
    hasSpecials: specials.length > 0 || undefined,
    newSeason: undefined,
    startDates: facts.startDate ? [facts.startDate] : [],
    upcoming: upcoming.length > 0 ? upcoming : undefined,
    listStatuses: entry ? [entry.status] : undefined,
    sizeGB: sumGB(files),
    installedEpisodes: files.length,
    watched: undefined,
    resumeMinutes: undefined,
    resumeRuntimeMin: undefined,
    resumeSeason: undefined,
    resumeEpisode: undefined,
    lastPlayedAt: undefined,
    nextMissing: undefined,
    ...state,
  };
}

function toParts(input: SeriesInput, card: Card, facts: AnimeFacts): CardParts {
  const { series, thresholds, rewatch, getEntry } = input;
  const filledCard: Card = {
    ...card,
    episodes: fillCardEpisodes(card.episodes, facts, (file) => file.item.IndexNumberEnd),
  };
  const entry = getEntry?.(filledCard.id);
  const state = readWatchState(series, filledCard, entry, { thresholds, rewatch });
  return {
    ...filledCard,
    facts,
    fields: describeCard(input, filledCard, facts, state),
    progress: entry?.progress ?? 0,
    state,
  };
}

export type KnownText = Omit<TmdbDetailEpisodeDto, 'watched'> & { watched: boolean };

/** An episode without a file, with the number that files and downloads use. */
export function describeKnown(
  { season, number, known }: Episode,
  text: KnownText | undefined,
  fallbackAirDate = ''
): KnownText {
  const isNamed = text && text.title !== `Episode ${text.number}`;
  return {
    overview: '',
    durationMin: 0,
    still: '',
    downloaded: false,
    watched: false,
    ...text,
    airDate: text?.airDate || known?.airDate || fallbackAirDate,
    title: isNamed ? text.title : `Episode ${number}`,
    season,
    number,
  };
}

export class AnimeCards {
  constructor(
    private readonly deps: {
      series: Pick<AnimeSeries, 'place' | 'listEntries'>;
      facts: Pick<AnimeFactsStore, 'get' | 'refresh'>;
    }
  ) {}

  private divide({ series, files, known }: SeriesInput): DividedSeries<CardFile, KnownEpisode> {
    const { series: places, facts } = this.deps;
    return divideSeries({ series: places, getFacts: (id) => facts.get(id) }, idsOf(series), toFiles(files), known);
  }

  /** Which episode of which entry each of these is. */
  place(series: JellyfinItemDto, episodes: LibraryEpisode[]): CardPlace[] {
    const { owners } = placeBest(this.deps.series, idsOf(series), episodes).placed;
    return [...owners].map(([episode, { id, last }]) => ({ entryId: id, own: last, episode }));
  }

  /** Finds the owning AniList entry for real season/episode numbers. */
  findOwner(ids: SeriesIds, season: number, numbers: number[]): number | undefined {
    const site: ListSite = ids.tvdb ? 'tvdb' : 'tmdb';
    const { owners } = this.deps.series.place(site, ids, numbers.map((number) => ({ season, number })));
    return owners.values().next().value?.id;
  }

  /** Planned AniList-to-site numbering for an entry before its detail page loads. */
  readPlannedNumbers(entryId: number, ids: SeriesIds): JoinedSeasons | undefined {
    const sites: ListSite[] = ids.tvdb ? ['tvdb', 'tmdb'] : ['tmdb', 'tvdb'];
    const limit = this.deps.facts.get(entryId)?.episodes;
    for (const site of sites) {
      const showId = ids[site];
      if (!showId) continue;
      const found = this.deps.series.listEntries(site, ids, []).find((entry) => entry.id === entryId);
      if (!found) continue;
      const mapped = expandPlaceSpans(found.places, { site, id: showId }, limit);
      if (mapped.length > 0) return readNumbers(mapped);
    }
    return undefined;
  }

  /** The entries a series has files of, to load what AniList says about them. */
  listInstalled(input: SeriesInput): number[] {
    return this.divide(input).cards.filter(({ episodes }) => episodes.some((ep) => ep.file)).map(({ id }) => id);
  }

  /**
   * The cards of an installed series, and the files that no entry has. Null while AniList did not
   * say yet what an entry is, so the series stays as it is until then.
   */
  split(input: SeriesInput): { cards: CardParts[]; rest: JellyfinItemDto[] } | null {
    const { cards, rest } = this.divide(input);
    const installed = cards.filter(({ episodes }) => episodes.some((ep) => ep.file));
    if (installed.length === 0) return null;
    const parts: CardParts[] = [];
    for (const card of installed) {
      const facts = this.deps.facts.get(card.id);
      if (!facts) return null;
      parts.push(toParts(input, card, facts));
    }
    const unnumbered = input.files.filter((item) => item.LocationType !== 'Virtual' && item.IndexNumber === undefined);
    return { cards: parts, rest: [...rest.map(({ item }) => item), ...unnumbered] };
  }

  /** One card, also when nothing of it is installed. */
  async open(id: number, input: SeriesInput): Promise<CardParts | null> {
    await this.deps.facts.refresh([id]);
    const facts = this.deps.facts.get(id);
    if (!facts) return null;
    const card = this.divide(input).cards.find((own) => own.id === id) ?? { id, episodes: [], specials: [] };
    return toParts(input, card, facts);
  }
}
