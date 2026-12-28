import path from 'node:path';
import {
  ANILIST_PAGE,
  askAniList,
  DatedEntry,
  findUnlinkedEntries,
  startOf,
} from '../services/anilistPublic.js';
import type { AnimeIds } from '../services/animeIds.js';
import type { AnimeRun } from '../services/joinedSeasons.js';
import { sleep } from '../utils/sleep.js';
import { readJsonFile, writeJsonFile } from './jsonFile.js';

const FRESH_MS = 30 * 24 * 60 * 60_000;
const RETRY_MS = 5 * 60_000;
const UNKNOWN_FRESH_MS = 3 * 24 * 60 * 60_000;
const MAX_SEARCHES = 10;
export const MIN_TAG_RANK = 75;
const SKIPPED_CATEGORIES = /^(?:Cast|Technical)/;
const SKIPPED = new Set(['Heterosexual', 'Hentai']);
const MAX_MOVIE_HOPS = 2;

const MOVIE_RELATION_TYPES = new Set([
  'PREQUEL', 'SEQUEL', 'PARENT', 'SIDE_STORY', 'SPIN_OFF',
  'ALTERNATIVE', 'SUMMARY', 'COMPILATION', 'CONTAINS',
]);

export interface AnimeTitle {
  key: string;
  title: string;
  originalTitle?: string;
  releaseDate?: string;
}

export interface RelatedNode {
  id: number;
  type: string | null;
  format: string | null;
  title?: { romaji?: string | null; english?: string | null };
  startDate: DatedEntry['startDate'];
}

export interface TaggedEntry {
  id: number;
  format: string | null;
  title?: { romaji?: string | null; english?: string | null };
  popularity: number | null;
  episodes: number | null;
  startDate: DatedEntry['startDate'];
  endDate: DatedEntry['startDate'];
  genres: string[];
  tags: {
    name: string;
    rank: number;
    category: string;
    isGeneralSpoiler: boolean;
    isMediaSpoiler: boolean;
    isAdult: boolean;
  }[];
  relations?: { edges: { relationType: string; node: RelatedNode }[] };
}

export interface AnimeMovieHint {
  titles: string[];
  airDate: string;
}

interface Known {
  genres: string[];
  runs?: AnimeRun[];
  movies?: AnimeMovieHint[];
  at: string;
}

const RELATION_FIELDS = `relations {
  edges {
    relationType(version: 2)
    node { id type format title { romaji english } startDate { year month day } }
  }
}`;

const QUERY = `query ($ids: [Int]) {
  Page(perPage: ${ANILIST_PAGE}) {
    media(id_in: $ids, type: ANIME) {
      id format title { romaji english } popularity genres episodes
      startDate { year month day } endDate { year month day }
      tags { name rank category isGeneralSpoiler isMediaSpoiler isAdult }
      ${RELATION_FIELDS}
    }
  }
}`;

const MOVIE_RELATIONS_QUERY = `query ($ids: [Int]) {
  Page(perPage: ${ANILIST_PAGE}) {
    media(id_in: $ids, type: ANIME) {
      id format title { romaji english } startDate { year month day }
      ${RELATION_FIELDS}
    }
  }
}`;

/** The genres of a title, then its tags from the best fitting on, without any that spoil it. */
export function readGenres(entries: TaggedEntry[]): string[] {
  const isMain = ({ format }: TaggedEntry) => format !== 'OVA' && format !== 'SPECIAL';
  const [main] = [...entries].sort(
    (a, b) => Number(isMain(b)) - Number(isMain(a)) || (b.popularity ?? 0) - (a.popularity ?? 0)
  );
  if (!main) return [];
  const tags = main.tags
    .filter(
      (tag) =>
        tag.rank >= MIN_TAG_RANK &&
        !tag.isGeneralSpoiler &&
        !tag.isMediaSpoiler &&
        !tag.isAdult &&
        !SKIPPED_CATEGORIES.test(tag.category)
    )
    .sort((a, b) => b.rank - a.rank)
    .map(({ name }) => name);
  return [...new Set([...main.genres, ...tags])].filter((name) => !SKIPPED.has(name));
}

function titlesOf(title?: { romaji?: string | null; english?: string | null }): string[] {
  return [
    ...new Set(
      [title?.romaji, title?.english].map((value) => value?.trim() ?? '').filter(Boolean)
    ),
  ];
}

function toMovieHint(node: {
  title?: { romaji?: string | null; english?: string | null };
  startDate: DatedEntry['startDate'];
}): AnimeMovieHint {
  return { titles: titlesOf(node.title), airDate: startOf({ startDate: node.startDate }) };
}

function toRun({ format, title, episodes, startDate, endDate }: TaggedEntry): AnimeRun {
  const run: AnimeRun = {
    format,
    episodes,
    start: startOf({ startDate }),
    end: startOf({ startDate: endDate }),
  };
  if (format === 'MOVIE') run.titles = titlesOf(title);
  return run;
}

interface MovieGraph {
  nodes: Map<number, RelatedNode>;
  byKey: Map<string, Set<number>>;
  parents: Map<number, Set<string>>;
  frontier: Set<number>;
}

function linkMovie(graph: MovieGraph, movieId: number, key: string): void {
  let keys = graph.parents.get(movieId);
  if (!keys) graph.parents.set(movieId, (keys = new Set()));
  keys.add(key);
  let ids = graph.byKey.get(key);
  if (!ids) graph.byKey.set(key, (ids = new Set()));
  ids.add(movieId);
}

function isMovieEdge(edge: { relationType: string; node: RelatedNode }): boolean {
  return (
    MOVIE_RELATION_TYPES.has(edge.relationType) &&
    edge.node?.type === 'ANIME' &&
    edge.node.format === 'MOVIE'
  );
}

function collectMovieEdges(entry: TaggedEntry, nodes: Map<number, RelatedNode>): number[] {
  if (entry.format === 'MOVIE' && !nodes.has(entry.id)) {
    nodes.set(entry.id, {
      id: entry.id,
      type: 'ANIME',
      format: entry.format,
      title: entry.title,
      startDate: entry.startDate,
    });
  }
  const found: number[] = [];
  for (const edge of entry.relations?.edges ?? []) {
    if (!isMovieEdge(edge)) continue;
    if (!nodes.has(edge.node.id)) nodes.set(edge.node.id, edge.node);
    found.push(edge.node.id);
  }
  return found;
}

async function fetchEntriesByIds(ids: number[], query: string): Promise<Map<number, TaggedEntry>> {
  const map = new Map<number, TaggedEntry>();
  for (let i = 0; i < ids.length; i += ANILIST_PAGE) {
    const { media } = await askAniList<TaggedEntry>(query, { ids: ids.slice(i, i + ANILIST_PAGE) });
    for (const entry of media) map.set(entry.id, entry);
  }
  return map;
}

function seedMovieGraph(
  idsOf: Map<string, number[]>,
  entries: Map<number, TaggedEntry>
): MovieGraph {
  const graph: MovieGraph = { nodes: new Map(), byKey: new Map(), parents: new Map(), frontier: new Set() };
  for (const [key, ids] of idsOf) {
    for (const entry of ids.flatMap((id) => entries.get(id) ?? [])) {
      if (entry.format === 'MOVIE') linkMovie(graph, entry.id, key);
      for (const id of collectMovieEdges(entry, graph.nodes)) {
        linkMovie(graph, id, key);
        graph.frontier.add(id);
      }
    }
  }
  return graph;
}

function mergeMovieHop(graph: MovieGraph, extra: Map<number, TaggedEntry>): void {
  for (const [movieId, movieEntry] of extra) {
    const owners = graph.parents.get(movieId);
    if (!owners?.size) continue;
    const existing = graph.nodes.get(movieId);
    if (existing) {
      graph.nodes.set(movieId, {
        ...existing,
        title: movieEntry.title ?? existing.title,
        startDate: movieEntry.startDate ?? existing.startDate,
      });
    }
    for (const edge of movieEntry.relations?.edges ?? []) {
      if (!isMovieEdge(edge)) continue;
      if (!graph.nodes.has(edge.node.id)) {
        graph.nodes.set(edge.node.id, edge.node);
        graph.frontier.add(edge.node.id);
      }
      for (const key of owners) linkMovie(graph, edge.node.id, key);
    }
  }
}

async function expandMovieGraph(graph: MovieGraph, queried: Set<number>): Promise<void> {
  for (let hop = 0; hop < MAX_MOVIE_HOPS && graph.frontier.size > 0; hop += 1) {
    const toFetch = [...graph.frontier].filter((id) => !queried.has(id));
    graph.frontier = new Set();
    if (toFetch.length === 0) break;
    for (const id of toFetch) queried.add(id);
    mergeMovieHop(graph, await fetchEntriesByIds(toFetch, MOVIE_RELATIONS_QUERY));
  }
}

async function resolveTitleIds(
  titles: AnimeTitle[],
  animeIds: Pick<AnimeIds, 'findEntries'>
): Promise<Map<string, number[]>> {
  const idsOf = new Map<string, number[]>();
  let searches = 0;
  for (const title of titles) {
    let ids = await animeIds.findEntries(title.key);
    if (ids.length === 0 && title.releaseDate) {
      if (searches === MAX_SEARCHES) continue;
      searches += 1;
      ids = await findUnlinkedEntries(title);
    }
    idsOf.set(title.key, ids);
  }
  return idsOf;
}

/** Keeps the genres and tags AniList has for the anime people open or have. */
export class AnimeGenreStore {
  private readonly filePath: string;
  private readonly known: Map<string, Known>;
  private readonly loading = new Set<string>();
  private retryAt = 0;

  constructor(
    dataDir: string,
    private readonly animeIds: Pick<AnimeIds, 'findEntries'>,
    /** Told which titles got other movies than before. */
    private readonly onMoviesChanged: (keys: string[]) => void = () => {}
  ) {
    this.filePath = path.join(dataDir, 'anime-genres.json');
    this.known = new Map(Object.entries((readJsonFile(this.filePath) ?? {}) as object));
  }

  get(key: string): string[] | undefined {
    const genres = this.known.get(key)?.genres;
    return genres?.length ? genres : undefined;
  }

  getRuns(key: string): AnimeRun[] | undefined {
    return this.known.get(key)?.runs;
  }

  getMovies(key: string): AnimeMovieHint[] {
    const known = this.known.get(key);
    if (known?.movies !== undefined) return known.movies;
    return (known?.runs ?? [])
      .filter((run) => run.format === 'MOVIE')
      .map((run) => ({ titles: run.titles ?? [], airDate: run.start }));
  }

  async refresh(titles: AnimeTitle[], waitMs: number): Promise<void> {
    const now = Date.now();
    if (now < this.retryAt) return;
    const due = titles.filter(({ key }) => {
      const known = this.known.get(key);
      const needsMovies = key.startsWith('tv:') && known?.movies === undefined;
      const hasMovieTitles = !known?.runs?.some(
        (run) => run.format === 'MOVIE' && run.titles === undefined
      );
      const isSettled =
        known?.genres.length && known.runs?.every((run) => run.end) && hasMovieTitles && !needsMovies;
      const age = needsMovies ? Infinity : now - Date.parse((known?.runs && known.at) ?? '');
      return !this.loading.has(key) && !(age < (isSettled ? FRESH_MS : UNKNOWN_FRESH_MS));
    });
    if (due.length === 0) return;
    for (const { key } of due) this.loading.add(key);
    const work = this.load(due)
      .catch((err) => {
        this.retryAt = Date.now() + RETRY_MS;
        console.warn('[anime genres]', err instanceof Error ? err.message : err);
      })
      .finally(() => {
        for (const { key } of due) this.loading.delete(key);
      });
    await Promise.race([work, sleep(waitMs)]);
  }

  private async load(titles: AnimeTitle[]): Promise<void> {
    const idsOf = await resolveTitleIds(titles, this.animeIds);
    const wanted = [...new Set([...idsOf.values()].flat())];
    const entries = await fetchEntriesByIds(wanted, QUERY);
    const graph = seedMovieGraph(idsOf, entries);
    await expandMovieGraph(graph, new Set(entries.keys()));

    const at = new Date().toISOString();
    const changed: string[] = [];
    for (const [key, ids] of idsOf) {
      const before = JSON.stringify(this.getMovies(key));
      const own = ids.flatMap((id) => entries.get(id) ?? []);
      const movies = [...(graph.byKey.get(key) ?? [])]
        .map((id) => graph.nodes.get(id))
        .filter((node): node is RelatedNode => Boolean(node))
        .map(toMovieHint);
      this.known.set(key, {
        genres: readGenres(own),
        runs: own.map(toRun),
        ...(key.startsWith('tv:') || movies.length > 0 ? { movies } : {}),
        at,
      });
      if (JSON.stringify(this.getMovies(key)) !== before) changed.push(key);
    }
    if (changed.length > 0) this.onMoviesChanged(changed);
    try {
      writeJsonFile(this.filePath, Object.fromEntries(this.known));
    } catch (err) {
      console.error('[anime genres] could not save:', err);
    }
  }
}

/** Anime shows what AniList says. Without that, it keeps its own genres. */
export function withAnimeGenres<T extends { category: string; genres: string[] }>(
  item: T,
  found: string[] | undefined
): T & { tmdbGenres?: string[] } {
  if (item.category !== 'anime') return item;
  const own = item.genres.filter((genre) => genre !== 'Animation');
  return { ...item, genres: found ?? own, ...(found ? { tmdbGenres: own } : {}) };
}
