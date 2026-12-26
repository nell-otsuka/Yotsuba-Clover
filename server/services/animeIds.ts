import path from 'node:path';
import { readJsonFile, writeJsonFile } from '../store/jsonFile.js';

/** Which AniList entry is which title on TMDB. Kept up by volunteers, new every week. */
const SOURCE = 'https://raw.githubusercontent.com/Fribb/anime-lists/master/anime-list-mini.json';
const FRESH_MS = 7 * 24 * 60 * 60_000;
const RETRY_MS = 15 * 60_000;

interface SourceEntry {
  anilist_id?: number;
  themoviedb_id?: { tv?: number; movie?: number[] };
  season?: { tmdb?: number; tvdb?: number };
  episode_offset?: { tmdb?: number; tvdb?: number };
}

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

interface Saved {
  savedAt: string;
  /** AniList ids of every title, by `tv:<TMDB id>` or `movie:<TMDB id>`. */
  titles: Record<string, number[]>;
  /** By AniList id. Missing in lists that were saved before it was used. */
  places?: Record<string, EntryPlace[]>;
}

export function readAnimeIds(entries: SourceEntry[]): Saved['titles'] {
  const titles: Saved['titles'] = {};
  for (const { anilist_id: id, themoviedb_id: tmdb } of entries) {
    const key = tmdb?.tv ? `tv:${tmdb.tv}` : tmdb?.movie?.[0] && `movie:${tmdb.movie[0]}`;
    if (id && key) (titles[key] ??= []).push(id);
  }
  return titles;
}

export function readPlaces(entries: SourceEntry[]): Record<string, EntryPlace[]> {
  const places: Record<string, EntryPlace[]> = {};
  for (const { anilist_id: id, season, episode_offset: offset } of entries) {
    if (!id || !season) continue;
    const own = (['tvdb', 'tmdb'] as const).flatMap((site) =>
      season[site] === undefined ? [] : [{ season: season[site], offset: offset?.[site] ?? 0 }]
    );
    const [first, second] = own;
    const isSame = second?.season === first?.season && second?.offset === first?.offset;
    if (first) places[id] = isSame ? [first] : own;
  }
  return places;
}

/** Links AniList and TMDB by their ids, so nothing has to be guessed from names. */
export class AnimeIds {
  private readonly filePath: string;
  private saved: Saved | null;
  private keys = new Map<number, string>();
  private loading: Promise<void> | null = null;
  private failedAt = 0;

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'anime-ids.json');
    this.saved = readJsonFile(this.filePath) as Saved | null;
    this.fillKeys();
  }

  /** The AniList entries of a title, most often one for every season. */
  async findEntries(key: string): Promise<number[]> {
    await this.load();
    return this.saved?.titles[key] ?? [];
  }

  /** The same with the season each of them is, as far as that is known. */
  async findPlaces(key: string): Promise<ListedEntry[]> {
    await this.load();
    return this.listEntries(key).map((id) => ({ id, places: this.saved?.places?.[id] ?? [] }));
  }

  /** The AniList entries of a title, as far as the list is loaded. */
  listEntries(key: string): number[] {
    return this.saved?.titles[key] ?? [];
  }

  /** The title an AniList entry belongs to. */
  findTitle(anilistId: number): string | undefined {
    return this.keys.get(anilistId);
  }

  has(key: string): boolean {
    return Boolean(this.saved?.titles[key]);
  }

  private fillKeys(): void {
    this.keys = new Map(
      Object.entries(this.saved?.titles ?? {}).flatMap(([key, ids]) =>
        ids.map((id) => [id, key] as const)
      )
    );
  }

  /** Only the very first time has to be waited for. An older list is used until the new one is in. */
  async load(): Promise<void> {
    const isFresh = this.saved?.places && Date.now() - Date.parse(this.saved.savedAt) < FRESH_MS;
    if (isFresh || Date.now() - this.failedAt < RETRY_MS) return;
    this.loading ??= this.download()
      .catch((err) => {
        this.failedAt = Date.now();
        console.warn('[anime ids]', err instanceof Error ? err.message : err);
      })
      .finally(() => (this.loading = null));
    if (!this.saved) await this.loading;
  }

  private async download(): Promise<void> {
    const res = await fetch(SOURCE, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`The list of anime ids could not be loaded (${res.status})`);
    const entries = (await res.json()) as SourceEntry[];
    const titles = readAnimeIds(entries);
    if (Object.keys(titles).length === 0) throw new Error('The list of anime ids is empty');
    this.saved = { savedAt: new Date().toISOString(), titles, places: readPlaces(entries) };
    this.fillKeys();
    writeJsonFile(this.filePath, this.saved);
  }
}
