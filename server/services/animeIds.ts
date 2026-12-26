import path from 'node:path';
import { readJsonFile, writeJsonFile } from '../store/jsonFile.js';

/** Which AniList entry is which title on TMDB. Kept up by volunteers, new every week. */
const SOURCE = 'https://raw.githubusercontent.com/Fribb/anime-lists/master/anime-list-mini.json';
const FRESH_MS = 7 * 24 * 60 * 60_000;
const RETRY_MS = 15 * 60_000;

interface SourceEntry {
  anilist_id?: number;
  themoviedb_id?: { tv?: number; movie?: number[] };
}

/** AniList ids of every title, by `tv:<TMDB id>` or `movie:<TMDB id>`. */
type Saved = { savedAt: string; titles: Record<string, number[]> };

export function readAnimeIds(entries: SourceEntry[]): Saved['titles'] {
  const titles: Saved['titles'] = {};
  for (const { anilist_id: id, themoviedb_id: tmdb } of entries) {
    const key = tmdb?.tv ? `tv:${tmdb.tv}` : tmdb?.movie?.[0] && `movie:${tmdb.movie[0]}`;
    if (id && key) (titles[key] ??= []).push(id);
  }
  return titles;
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
    await this.refresh();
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
  private async refresh(): Promise<void> {
    const isFresh = this.saved && Date.now() - Date.parse(this.saved.savedAt) < FRESH_MS;
    if (isFresh || Date.now() - this.failedAt < RETRY_MS) return;
    this.loading ??= this.load()
      .catch((err) => {
        this.failedAt = Date.now();
        console.warn('[anime ids]', err instanceof Error ? err.message : err);
      })
      .finally(() => (this.loading = null));
    if (!this.saved) await this.loading;
  }

  private async load(): Promise<void> {
    const res = await fetch(SOURCE, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`The list of anime ids could not be loaded (${res.status})`);
    const titles = readAnimeIds((await res.json()) as SourceEntry[]);
    if (Object.keys(titles).length === 0) throw new Error('The list of anime ids is empty');
    this.saved = { savedAt: new Date().toISOString(), titles };
    this.fillKeys();
    writeJsonFile(this.filePath, this.saved);
  }
}
