import path from 'node:path';
import { readJsonFile, writeJsonFile } from '../store/jsonFile.js';
import { readAnimeList } from './animeList.js';
import type { ListedAnime, ListedPlace, ListSite, RawAnimeList } from './animeList.js';

/** Kept up by volunteers and new every day. */
const SOURCE =
  'https://github.com/anibridge/anibridge-mappings/releases/download/v3/mappings.min.json';
const FRESH_MS = 24 * 60 * 60_000;
const RETRY_MS = 15 * 60_000;
const DOWNLOAD_TIMEOUT_MS = 60_000;

/** Where an entry is in a series. */
export interface EntryPlace {
  season: number;
  /** How many episodes of the season come before it. */
  offset: number;
}

export interface ListedEntry {
  id: number;
  /** TMDB and TheTVDB can count seasons differently. Empty when nobody knows. */
  places: EntryPlace[];
}

interface Index {
  /** AniList ids of every title, by `tv:<TMDB id>` or `movie:<TMDB id>`. */
  titles: Record<string, number[]>;
  /** By AniList id. */
  places: Record<string, EntryPlace[]>;
}

/** Files from before have the index of another list. It is used until the new list is in. */
interface Saved extends Partial<Index> {
  savedAt: string;
  entries?: Record<string, ListedAnime>;
}

export interface ShowEntry {
  id: number;
  places: ListedPlace[];
}

const firstOf = (place: ListedPlace) => Math.min(...place.spans.map((span) => span.entry[0]));

/** Where the first episode is. A regular season counts more than the specials. */
function findStart(places: ListedPlace[], site: ListedPlace['site']): ListedPlace | undefined {
  const [first] = places
    .filter((place) => place.site === site)
    .sort((a, b) => Number(a.season === 0) - Number(b.season === 0) || firstOf(a) - firstOf(b));
  return first;
}

/** Many series are only listed with TheTVDB, while another entry of them says which one it is on TMDB. */
function linkShows(entries: ListedAnime[]): Map<number, number> {
  const votes = new Map<number, Map<number, number>>();
  for (const { places } of entries) {
    const show = findStart(places, 'tmdb')?.show;
    const tvdb = findStart(places, 'tvdb')?.show;
    if (!show || !tvdb) continue;
    const own = votes.get(tvdb) ?? new Map<number, number>();
    votes.set(tvdb, own.set(show, (own.get(show) ?? 0) + 1));
  }
  return new Map(
    [...votes].map(([tvdb, shows]) => [tvdb, [...shows].sort((a, b) => b[1] - a[1])[0][0]])
  );
}

function findKey({ places, movies }: ListedAnime, shows: Map<number, number>): string | null {
  const [tmdb, tvdb] = [findStart(places, 'tmdb'), findStart(places, 'tvdb')];
  const isExtra = [tmdb, tvdb].every((place) => !place || place.season === 0);
  // Movies are often listed as a special of their series too
  if (movies.length > 0 && isExtra) return `movie:${movies[0]}`;
  const show = tmdb?.show ?? (tvdb && shows.get(tvdb.show));
  return show ? `tv:${show}` : null;
}

export function indexAnimeList(entries: Record<string, ListedAnime>): Index {
  const shows = linkShows(Object.values(entries));
  const index: Index = { titles: {}, places: {} };
  for (const [id, entry] of Object.entries(entries)) {
    const key = findKey(entry, shows);
    if (key) (index.titles[key] ??= []).push(Number(id));
    const own = (['tvdb', 'tmdb'] as const).flatMap((site) => {
      const place = findStart(entry.places, site);
      if (!place) return [];
      const [first] = [...place.spans].sort((a, b) => a.entry[0] - b.entry[0]);
      return [{ season: place.season, offset: first.season[0][0] - first.entry[0] }];
    });
    const [first, second] = own;
    const isSame = second?.season === first?.season && second?.offset === first?.offset;
    if (first) index.places[id] = isSame ? [first] : own;
  }
  return index;
}

function groupByShow(entries: Record<string, ListedAnime>): Map<string, ShowEntry[]> {
  const shows = new Map<string, ShowEntry[]>();
  for (const [id, { places }] of Object.entries(entries)) {
    for (const key of new Set(places.map(({ site, show }) => `${site}:${show}`))) {
      shows.set(key, [...(shows.get(key) ?? []), { id: Number(id), places }]);
    }
  }
  return shows;
}

/** Links AniList and TMDB by their ids, so nothing has to be guessed from names. */
export class AnimeIds {
  private readonly filePath: string;
  private savedAt = 0;
  private index: Index | null = null;
  private keys = new Map<number, string>();
  private shows = new Map<string, ShowEntry[]>();
  private entries: Record<string, ListedAnime> = {};
  private loading: Promise<void> | null = null;
  private failedAt = 0;

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'anime-ids.json');
    const saved = readJsonFile(this.filePath) as Saved | null;
    if (saved) this.use(saved);
  }

  /** The AniList entries of a title, most often one for every season. */
  async findEntries(key: string): Promise<number[]> {
    await this.load();
    return this.listEntries(key);
  }

  /** The same with the season each of them is, as far as that is known. */
  async findPlaces(key: string): Promise<ListedEntry[]> {
    await this.load();
    return this.listEntries(key).map((id) => ({ id, places: this.index?.places[id] ?? [] }));
  }

  /** The AniList entries of a title, as far as the list is loaded. */
  listEntries(key: string): number[] {
    return this.index?.titles[key] ?? [];
  }

  /** The entries of a series with the episodes each of them has, as far as the list is loaded. */
  listByShow(site: ListSite, show: number): ShowEntry[] {
    return this.shows.get(`${site}:${show}`) ?? [];
  }

  /** The series on TheTVDB that most entries of a title are in. */
  findTvdb(key: string): number | undefined {
    const votes = new Map<number, number>();
    for (const id of this.listEntries(key)) {
      const show = findStart(this.entries[id]?.places ?? [], 'tvdb')?.show;
      if (show) votes.set(show, (votes.get(show) ?? 0) + 1);
    }
    return [...votes].sort((a, b) => b[1] - a[1])[0]?.[0];
  }

  /** The other way around. */
  findTmdb(tvdbId: number): number | undefined {
    const votes = new Map<number, number>();
    for (const { id } of this.listByShow('tvdb', tvdbId)) {
      const [kind, tmdbId] = (this.findTitle(id) ?? '').split(':');
      if (kind === 'tv') votes.set(Number(tmdbId), (votes.get(Number(tmdbId)) ?? 0) + 1);
    }
    return [...votes].sort((a, b) => b[1] - a[1])[0]?.[0];
  }

  /** The series on TheTVDB an entry has regular episodes in. */
  findShow(anilistId: number): number | undefined {
    const place = findStart(this.entries[anilistId]?.places ?? [], 'tvdb');
    return place && place.season > 0 ? place.show : undefined;
  }

  /** The title an AniList entry belongs to. */
  findTitle(anilistId: number): string | undefined {
    return this.keys.get(anilistId);
  }

  has(key: string): boolean {
    return Boolean(this.index?.titles[key]);
  }

  private use({ savedAt, entries, titles = {}, places = {} }: Saved): void {
    this.savedAt = entries ? Date.parse(savedAt) : 0;
    this.index = entries ? indexAnimeList(entries) : { titles, places };
    this.keys = new Map(
      Object.entries(this.index.titles).flatMap(([key, ids]) => ids.map((id) => [id, key] as const))
    );
    this.entries = entries ?? {};
    this.shows = groupByShow(this.entries);
  }

  /** Only the very first time has to be waited for. An older list is used until the new one is in. */
  async load(): Promise<void> {
    if (Date.now() - this.savedAt < FRESH_MS || Date.now() - this.failedAt < RETRY_MS) return;
    this.loading ??= this.download()
      .catch((err) => {
        this.failedAt = Date.now();
        console.warn('[anime ids]', err instanceof Error ? err.message : err);
      })
      .finally(() => (this.loading = null));
    if (!this.index) await this.loading;
  }

  private async download(): Promise<void> {
    const res = await fetch(SOURCE, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`The list of anime ids could not be loaded (${res.status})`);
    const entries = readAnimeList((await res.json()) as RawAnimeList);
    if (Object.keys(entries).length === 0) throw new Error('The list of anime ids is empty');
    const saved = { savedAt: new Date().toISOString(), entries };
    writeJsonFile(this.filePath, saved);
    this.use(saved);
  }
}
