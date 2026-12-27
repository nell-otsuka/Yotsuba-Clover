import path from 'node:path';
import {
  ANILIST_PAGE,
  askAniList,
  DatedEntry,
  findUnlinkedEntries,
  startOf,
} from '../services/anilistPublic.js';
import { AnimeIds } from '../services/animeIds.js';
import { AnimeRun } from '../services/joinedSeasons.js';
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
}

const QUERY = `query ($ids: [Int]) {
  Page(perPage: ${ANILIST_PAGE}) {
    media(id_in: $ids, type: ANIME) {
      id format title { romaji english } popularity genres episodes
      startDate { year month day } endDate { year month day }
      tags { name rank category isGeneralSpoiler isMediaSpoiler isAdult }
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

interface Known {
  genres: string[];
  /** Its entries. Missing in what was saved before they were used. */
  runs?: AnimeRun[];
  at: string;
}

function toRun({ format, title, episodes, startDate, endDate }: TaggedEntry): AnimeRun {
  const run: AnimeRun = {
    format,
    episodes,
    start: startOf({ startDate }),
    end: startOf({ startDate: endDate }),
  };
  if (format === 'MOVIE') {
    run.titles = [
      ...new Set(
        [title?.romaji, title?.english]
          .map((value) => value?.trim() ?? '')
          .filter(Boolean)
      ),
    ];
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

  /** Movie entries for a title, used to filter theatrical films out of Season 0 specials. */
  getMovies(key: string): { titles: string[]; airDate: string }[] {
    return (this.known.get(key)?.runs ?? [])
      .filter((run) => run.format === 'MOVIE')
      .map((run) => ({ titles: run.titles ?? [], airDate: run.start }));
  }

  /** Loads what is missing or old, and waits for it only for a moment. */
  async refresh(titles: AnimeTitle[], waitMs: number): Promise<void> {
    const now = Date.now();
    if (now < this.retryAt) return;
    const due = titles.filter(({ key }) => {
      const known = this.known.get(key);
      const hasMovieTitles = !known?.runs?.some(
        (run) => run.format === 'MOVIE' && run.titles === undefined
      );
      const isSettled =
        known?.genres.length && known.runs?.every((run) => run.end) && hasMovieTitles;
      const age = now - Date.parse((known?.runs && known.at) ?? '');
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
    const at = new Date().toISOString();
    for (const [key, ids] of idsOf) {
      const own = ids.flatMap((id) => entries.get(id) ?? []);
      this.known.set(key, { genres: readGenres(own), runs: own.map(toRun), at });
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
