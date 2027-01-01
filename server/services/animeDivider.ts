import type { AnimeFacts } from '../store/animeFactsStore.js';
import type { ListSite } from './animeList.js';
import { findEpisode, type PlacedSeries, type SeriesEpisode } from './animePlaces.js';
import type { AnimeSeries, SeriesIds } from './animeSeries.js';
import type { DatedEpisode } from './animeStart.js';

/** An episode of an entry. The season and number are the real ones that files and downloads use. */
export interface CardEpisode<File, Known> extends SeriesEpisode {
  /** How AniList counts it. */
  own: number;
  /** Set when one site episode or file holds multiple AniList episodes. */
  lastOwn?: number;
  /** Set for AniList episodes not listed by TMDB or TheTVDB yet. */
  unlisted?: true;
  file?: File;
  known?: Known;
}

export interface DividedCard<File, Known> {
  id: number;
  episodes: CardEpisode<File, Known>[];
  specials: CardEpisode<File, Known>[];
}

export interface DividedSeries<File, Known> {
  cards: DividedCard<File, Known>[];
  /** Files that belong to no entry. */
  rest: File[];
}

const SITES: ListSite[] = ['tvdb', 'tmdb'];
const MAIN_FORMATS = new Set(['TV', 'ONA', 'TV_SHORT']);

/** The site whose numbers fit best. Files are numbered like TheTVDB when both do. */
export function placeBest<Episode extends DatedEpisode>(
  series: Pick<AnimeSeries, 'place'>,
  ids: SeriesIds,
  episodes: Episode[]
): { site: ListSite; placed: PlacedSeries<Episode> } {
  const [tvdb, tmdb] = SITES.map((site) => ({ site, placed: series.place(site, ids, episodes) }));
  return tmdb.placed.owners.size > tvdb.placed.owners.size ? tmdb : tvdb;
}

/** Specials are shown with the main entry that aired last before them. */
function findMainCard<Card extends { id: number }>(
  cards: Card[],
  getFacts: (id: number) => AnimeFacts | undefined,
  airDate = ''
): Card | undefined {
  const startOf = (card: Card) => getFacts(card.id)?.startDate || '9999';
  const inOrder = [...cards].sort((a, b) => startOf(a).localeCompare(startOf(b)));
  const main = inOrder.filter((card) => MAIN_FORMATS.has(getFacts(card.id)?.format ?? ''));
  const among = main.length > 0 ? main : inOrder;
  return (airDate && among.filter((card) => startOf(card) <= airDate).at(-1)) || among[0];
}

/** Puts each special on a card. Those that are installed go on a card with files. */
function addSpecials<File extends DatedEpisode, Known extends DatedEpisode>(
  cards: DividedCard<File, Known>[],
  files: File[],
  known: Known[],
  getFacts: (id: number) => AnimeFacts | undefined
): void {
  const installed = cards.filter(({ episodes }) => episodes.some((ep) => ep.file));
  const among = installed.length > 0 ? installed : cards;
  const specials = new Map<number, { file?: File; known?: Known }>(files.map((file) => [file.number, { file }]));
  for (const episode of known) {
    specials.set(episode.number, { ...specials.get(episode.number), known: episode });
  }
  for (const [number, found] of specials) {
    const airDate = found.file?.airDate || found.known?.airDate;
    findMainCard(among, getFacts, airDate)?.specials.push({ season: 0, number, own: number, ...found });
  }
}

function mergeListedEpisode<File extends DatedEpisode, Known extends DatedEpisode>(
  card: DividedCard<File, Known>,
  episode: Known,
  match: { id: number; first: number; last: number },
  target: { site: ListSite; listedSite: ListSite; showId: number; places?: ReturnType<AnimeSeries['listEntries']>[number]['places'] }
): void {
  const { first, last } = match;
  const installed = card.episodes.find((ep) => ep.own === first);
  if (installed) {
    installed.known ??= episode;
    if (last > first && (installed.lastOwn ?? installed.own) < last) installed.lastOwn = last;
    return;
  }
  // Without places on the other site, both are taken to count the same
  const real =
    target.site === target.listedSite || !target.places?.length
      ? episode
      : findEpisode(target.places, { site: target.site, id: target.showId }, first);
  if (!real) return;
  card.episodes.push({
    season: real.season,
    number: real.number,
    own: first,
    ...(last > first ? { lastOwn: last } : {}),
    known: episode,
  });
}

/**
 * Divides a series into its AniList entries: what is installed, and what is only known. Both can
 * be numbered differently, so they meet by the number that AniList gives them.
 */
export function divideSeries<File extends DatedEpisode, Known extends DatedEpisode>(
  deps: {
    series: Pick<AnimeSeries, 'place' | 'listEntries'>;
    getFacts: (id: number) => AnimeFacts | undefined;
  },
  ids: SeriesIds,
  files: File[],
  known: Known[]
): DividedSeries<File, Known> {
  const { series, getFacts } = deps;
  const own = placeBest(series, ids, files);
  const listed = placeBest(series, ids, known);
  const cards = new Map<number, DividedCard<File, Known>>();
  const cardOf = (id: number) => {
    const card = cards.get(id) ?? { id, episodes: [], specials: [] };
    cards.set(id, card);
    return card;
  };
  for (const [file, { id, first, last }] of own.placed.owners) {
    cardOf(id).episodes.push({
      season: file.season,
      number: file.number,
      own: first,
      ...(last > first ? { lastOwn: last } : {}),
      file,
    });
  }

  const site = files.length > 0 || ids.tvdb ? own.site : listed.site;
  const showId = ids[site] ?? 0;
  const entries = new Map(series.listEntries(site, ids, files).map((entry) => [entry.id, entry.places]));
  for (const [episode, match] of listed.placed.owners) {
    mergeListedEpisode(cardOf(match.id), episode, match, {
      site,
      listedSite: listed.site,
      showId,
      places: entries.get(match.id),
    });
  }
  for (const card of cards.values()) card.episodes.sort((a, b) => a.own - b.own || a.number - b.number);

  addSpecials([...cards.values()], own.placed.specials, listed.placed.specials, getFacts);
  const rest = [...own.placed.unplaced, ...(cards.size === 0 ? own.placed.specials : [])];
  return { cards: [...cards.values()], rest };
}
