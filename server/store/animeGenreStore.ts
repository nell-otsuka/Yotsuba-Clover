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
/** A new title is often added to AniList or the links some days later, and its end is known late. */
const UNKNOWN_FRESH_MS = 3 * 24 * 60 * 60_000;
/** Titles without a link need a request each, so only a few at a time. */
const MAX_SEARCHES = 10;
/** Most people have to agree that a tag fits. */
export const MIN_TAG_RANK = 75;
/** Tags about how it was made, or that say little about a title. */
const SKIPPED_CATEGORIES = /^(?:Cast|Technical)/;
const SKIPPED = new Set(['Heterosexual', 'Hentai']);

export interface AnimeTitle {
  /** `movie:<TMDB id>` or `tv:<TMDB id>`. */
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

const MOVIE_RELATION_TYPES = new Set([
  'PREQUEL',
  'SEQUEL',
  'PARENT',
  'SIDE_STORY',
  'SPIN_OFF',
  'ALTERNATIVE',
  'SUMMARY',
  'COMPILATION',
  'CONTAINS',
]);

const MAX_MOVIE_HOPS = 2;

const QUERY = `query ($ids: [Int]) {
  Page(perPage: ${ANILIST_PAGE}) {
    media(id_in: $ids, type: ANIME) {
      id format title { romaji english } popularity genres episodes
      startDate { year month day } endDate { year month day }
      tags { name rank category isGeneralSpoiler isMediaSpoiler isAdult }
      relations {
        edges {
          relationType(version: 2)
          node { id type format title { romaji english } startDate { year month day } }
        }
      }
    }
  }
}`;

const MOVIE_RELATIONS_QUERY = `query ($ids: [Int]) {
  Page(perPage: ${ANILIST_PAGE}) {
    media(id_in: $ids, type: ANIME) {
      id format title { romaji english } startDate { year month day }
      relations {
        edges {
          relationType(version: 2)
          node { id type format title { romaji english } startDate { year month day } }
        }
      }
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

export interface AnimeMovieHint {
  titles: string[];
  airDate: string;
}

interface Known {
  genres: string[];
  /** Its entries. Missing in what was saved before they were used. */
  runs?: AnimeRun[];
  /** Franchise theatrical movie entries (own + related hops). Missing in older caches. */
  movies?: AnimeMovieHint[];
  at: string;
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
  return {
    titles: titlesOf(node.title),
    airDate: startOf({ startDate: node.startDate }),
  };
}

function toRun({ format, title, episodes, startDate, endDate }: TaggedEntry): AnimeRun {
  const run: AnimeRun = {
    format,
    episodes,
    start: startOf({ startDate }),
    end: startOf({ startDate: endDate }),
  };
  if (format === 'MOVIE') {
    run.titles = titlesOf(title);
  }
  return run;
}

/** Keeps the genres and tags AniList has for the anime people open or have. */
export class AnimeGenreStore {
  private readonly filePath: string;
  private readonly known: Map<string, Known>;
  private readonly loading = new Set<string>();
  private retryAt = 0;

  constructor(
    dataDir: string,
    private readonly animeIds: Pick<AnimeIds, 'findEntries'>
  ) {
    this.filePath = path.join(dataDir, 'anime-genres.json');
    this.known = new Map(Object.entries((readJsonFile(this.filePath) ?? {}) as object));
  }

  /** Undefined when AniList does not surely have this title. */
  get(key: string): string[] | undefined {
    const genres = this.known.get(key)?.genres;
    return genres?.length ? genres : undefined;
  }

  /** The AniList entries of a title. Undefined until they were asked for. */
  getRuns(key: string): AnimeRun[] | undefined {
    return this.known.get(key)?.runs;
  }

  /** Movie entries for a title (own + related franchise hops), used to filter theatrical films out of Season 0 specials. */
  getMovies(key: string): AnimeMovieHint[] {
    const known = this.known.get(key);
    if (known?.movies !== undefined) return known.movies;
    return (known?.runs ?? [])
      .filter((run) => run.format === 'MOVIE')
      .map((run) => ({ titles: run.titles ?? [], airDate: run.start }));
  }

  /** Loads what is missing or old, and waits for it only for a moment. */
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
        known?.genres.length &&
        known.runs?.every((run) => run.end) &&
        hasMovieTitles &&
        !needsMovies;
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
    const idsOf = new Map<string, number[]>();
    let searches = 0;
    for (const title of titles) {
      let ids = await this.animeIds.findEntries(title.key);
      if (ids.length === 0 && title.releaseDate) {
        if (searches === MAX_SEARCHES) continue;
        searches += 1;
        ids = await findUnlinkedEntries(title);
      }
      idsOf.set(title.key, ids);
    }

    const entries = new Map<number, TaggedEntry>();
    const wanted = [...new Set([...idsOf.values()].flat())];
    for (let i = 0; i < wanted.length; i += ANILIST_PAGE) {
      const ids = wanted.slice(i, i + ANILIST_PAGE);
      const { media } = await askAniList<TaggedEntry>(QUERY, { ids });
      for (const entry of media) entries.set(entry.id, entry);
    }
    const movieNodes = new Map<number, RelatedNode>();
    const collectMovies = (
      entry: Pick<TaggedEntry, 'id' | 'format' | 'title' | 'startDate' | 'relations'>
    ): number[] => {
      const discovered: number[] = [];
      if (entry.format === 'MOVIE' && !movieNodes.has(entry.id)) {
        movieNodes.set(entry.id, {
          id: entry.id,
          type: 'ANIME',
          format: entry.format,
          title: entry.title,
          startDate: entry.startDate,
        });
      }
      for (const edge of entry.relations?.edges ?? []) {
        const node = edge.node;
        if (!MOVIE_RELATION_TYPES.has(edge.relationType) || node?.type !== 'ANIME') continue;
        if (node.format !== 'MOVIE') continue;
        if (!movieNodes.has(node.id)) {
          movieNodes.set(node.id, node);
        }
        discovered.push(node.id);
      }
      return discovered;
    };

    const moviesByKey = new Map<string, Set<number>>();
    let frontier = new Set<number>();
    const movieParents = new Map<number, Set<string>>();
    const linkMovieToKey = (movieId: number, key: string) => {
      let keys = movieParents.get(movieId);
      if (!keys) {
        keys = new Set();
        movieParents.set(movieId, keys);
      }
      keys.add(key);
      let ids = moviesByKey.get(key);
      if (!ids) {
        ids = new Set();
        moviesByKey.set(key, ids);
      }
      ids.add(movieId);
    };

    for (const [key, ids] of idsOf) {
      const own = ids.flatMap((id) => entries.get(id) ?? []);
      for (const entry of own) {
        if (entry.format === 'MOVIE') linkMovieToKey(entry.id, key);
        for (const foundId of collectMovies(entry)) {
          linkMovieToKey(foundId, key);
          frontier.add(foundId);
        }
      }
    }

    const queriedMovies = new Set<number>(entries.keys());
    for (let hop = 0; hop < MAX_MOVIE_HOPS && frontier.size > 0; hop += 1) {
      const toFetch = [...frontier].filter((id) => !queriedMovies.has(id));
      frontier = new Set<number>();
      if (toFetch.length === 0) break;
      for (const id of toFetch) queriedMovies.add(id);

      const extra = new Map<number, TaggedEntry>();
      for (let i = 0; i < toFetch.length; i += ANILIST_PAGE) {
        const ids = toFetch.slice(i, i + ANILIST_PAGE);
        const { media } = await askAniList<TaggedEntry>(MOVIE_RELATIONS_QUERY, { ids });
        for (const entry of media) extra.set(entry.id, entry);
      }
      for (const [movieId, movieEntry] of extra) {
        const owners = movieParents.get(movieId);
        if (!owners?.size) continue;
        // Backfill missing startDate/titles if the relation stub omitted them
        const existing = movieNodes.get(movieId);
        if (existing) {
          movieNodes.set(movieId, {
            ...existing,
            title: movieEntry.title ?? existing.title,
            startDate: movieEntry.startDate ?? existing.startDate,
          });
        }
        for (const edge of movieEntry.relations?.edges ?? []) {
          const node = edge.node;
          if (!MOVIE_RELATION_TYPES.has(edge.relationType) || node?.type !== 'ANIME') continue;
          if (node.format !== 'MOVIE') continue;
          if (!movieNodes.has(node.id)) {
            movieNodes.set(node.id, node);
            frontier.add(node.id);
          }
          for (const key of owners) linkMovieToKey(node.id, key);
        }
      }
    }

    const at = new Date().toISOString();
    for (const [key, ids] of idsOf) {
      const own = ids.flatMap((id) => entries.get(id) ?? []);
      const movies = [...(moviesByKey.get(key) ?? [])]
        .map((id) => movieNodes.get(id))
        .filter((node): node is RelatedNode => Boolean(node))
        .map(toMovieHint);
      this.known.set(key, {
        genres: readGenres(own),
        runs: own.map(toRun),
        ...(key.startsWith('tv:') || movies.length > 0 ? { movies } : {}),
        at,
      });
    }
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
  // Says nothing when everything around it is animated too
  const own = item.genres.filter((genre) => genre !== 'Animation');
  return { ...item, genres: found ?? own, ...(found ? { tmdbGenres: own } : {}) };
}
