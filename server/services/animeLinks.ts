import path from 'node:path';
import { readJsonFile, writeJsonFile } from '../store/jsonFile.js';
import type { AnimeFacts, AnimeFactsStore } from '../store/animeFactsStore.js';
import type { AnimeIds } from './animeIds.js';
import { normalizeTitle } from './anilistMatcher.js';
import type { ListSite } from './animeList.js';
import type { SeriesEpisode } from './animePlaces.js';
import { type DatedEpisode, findStart, isExtra, type StartingEntry } from './animeStart.js';
import type { SeerrClient } from './seerrClient.js';

const DAY_MS = 24 * 60 * 60_000;
const CHECK_AGAIN_MS = DAY_MS;
/** Around its first day, an entry is added to the other sites any hour. */
const CHECK_NEW_MS = 60 * 60_000;
const NEW_MS = 30 * DAY_MS;
/** The longest line of sequels has fewer. */
const MAX_STEPS = 20;

/**
 * `list`: the ID list. `sequel`: through an entry that is in it. `name`: found on TMDB. `prequel`:
 * announced or just out, and what came before it is known. Looked for again until its episodes are listed.
 * `show`: the list only has it on TheTVDB.
 */
export type LinkSource = 'list' | 'sequel' | 'name' | 'prequel' | 'show' | 'admin';

export interface AnimeLink {
  /** `tv:<TMDB id>` or `movie:<TMDB id>`. */
  key: string;
  source: LinkSource;
}

/** Announced, or out for so short that the other sites may not have it. */
const isNew = ({ status, startDate }: AnimeFacts) =>
  status === 'NOT_YET_RELEASED' || Date.now() - Date.parse(startDate) < NEW_MS;

/** Without a key, nothing was found the last time. */
interface SavedLink {
  key?: string;
  source?: LinkSource;
  /** Where it begins. Days that change later do not move it. */
  starts?: Partial<Record<ListSite, SeriesEpisode>>;
  checkedAt: string;
}

interface LinkDeps {
  ids: Pick<AnimeIds, 'load' | 'findTitle' | 'findShow'>;
  facts: Pick<AnimeFactsStore, 'get' | 'refresh'>;
  seerr: Pick<SeerrClient, 'isOn' | 'search' | 'getMediaDetail'>;
  /** By the number of a series on TheTVDB. */
  findTmdbId: (tvdbId: number) => Promise<number | undefined>;
}

export const isTitleKey = (value: unknown): value is string =>
  typeof value === 'string' && /^(?:tv|movie):[1-9]\d{0,9}$/.test(value);

/**
 * Which title on TMDB an AniList entry belongs to. What an admin picked comes first, then the ID
 * list, and only for what is not in it the rules that were never wrong.
 */
export class AnimeLinks {
  private readonly filePath: string;
  private readonly saved: Map<number, SavedLink>;
  private readonly running = new Map<number, Promise<void>>();

  constructor(
    dataDir: string,
    private readonly deps: LinkDeps
  ) {
    this.filePath = path.join(dataDir, 'anime-links.json');
    const saved = (readJsonFile(this.filePath) ?? {}) as Record<string, SavedLink>;
    this.saved = new Map(Object.entries(saved).map(([id, link]) => [Number(id), link]));
  }

  /** As far as it is known already. */
  get(id: number): AnimeLink | null {
    const own = this.saved.get(id);
    if (own?.source === 'admin' && own.key) return { key: own.key, source: 'admin' };
    const listed = this.deps.ids.findTitle(id);
    if (listed) return { key: listed, source: 'list' };
    return own?.key && own.source ? { key: own.key, source: own.source } : null;
  }

  /** The entries of a title that are not there because of the ID list. */
  listOwn(key: string): number[] {
    return [...this.saved.keys()].filter((id) => {
      const link = this.get(id);
      return link?.key === key && link.source !== 'list';
    });
  }

  /** The first episode of an entry that is not in the list. */
  findStart(
    id: number,
    site: ListSite,
    episodes: DatedEpisode[],
    entry: StartingEntry
  ): SeriesEpisode | undefined {
    const own = this.saved.get(id);
    const known = own?.starts?.[site];
    if (!own || known) return known;
    const found = findStart(episodes, entry);
    if (!found) return undefined;
    return this.setStart(id, site, found);
  }

  getStart(id: number, site: ListSite): SeriesEpisode | undefined {
    return this.saved.get(id)?.starts?.[site];
  }

  setStart(id: number, site: ListSite, { season, number }: SeriesEpisode): SeriesEpisode {
    const own = this.saved.get(id);
    const known = own?.starts?.[site];
    if (known?.season === season && known.number === number) return known;
    this.saved.set(id, { checkedAt: '', ...own, starts: { ...own?.starts, [site]: { season, number } } });
    this.save();
    return { season, number };
  }

  /** Looks for a link when there is none, once a day. */
  async find(id: number): Promise<AnimeLink | null> {
    await this.deps.ids.load();
    const known = this.get(id);
    if (known && known.source !== 'prequel') return known;
    const facts = this.deps.facts.get(id);
    const againMs = !known && facts && isNew(facts) ? CHECK_NEW_MS : CHECK_AGAIN_MS;
    if (Date.now() - Date.parse(this.saved.get(id)?.checkedAt ?? '') < againMs) return known;
    let work = this.running.get(id);
    if (!work) {
      work = this.search(id).finally(() => this.running.delete(id));
      this.running.set(id, work);
    }
    await work;
    return this.get(id);
  }

  /** What an admin picks is used until they take it back. */
  pick(id: number, key: string | null): void {
    if (key) this.saved.set(id, { key, source: 'admin', checkedAt: new Date().toISOString() });
    else this.saved.delete(id);
    this.save();
  }

  private async search(id: number): Promise<void> {
    const { facts, seerr } = this.deps;
    await facts.refresh([id]);
    const entry = facts.get(id);
    // Nothing is remembered without an answer, so the next visit asks again
    if (!entry) throw new Error('AniList does not answer');
    const listed = (await this.findByShow(id)) ?? (seerr.isOn ? await this.findListed(entry) : null);
    // A link that was found once is not lost because the entry came out
    const before = this.get(id);
    const found = listed ?? (await this.findByPrequel(entry)) ?? (before?.source === 'prequel' ? before : null);
    // It is looked for again as soon as there is a Seerr
    if (!found && !seerr.isOn) return;
    this.saved.set(id, { ...found, checkedAt: new Date().toISOString() });
    this.save();
  }

  private async findByShow(id: number): Promise<AnimeLink | null> {
    const show = this.deps.ids.findShow(id);
    const tmdbId = show && (await this.deps.findTmdbId(show));
    return tmdbId ? { key: `tv:${tmdbId}`, source: 'show' } : null;
  }

  /** Through what TMDB says, which only Seerr can tell. */
  private async findListed(entry: AnimeFacts): Promise<AnimeLink | null> {
    const key = await this.findBySequel(entry);
    return key ? { key, source: 'sequel' } : this.findByName(entry);
  }

  /** Follows only sequels and prequels, and a special to its series. Side stories often lead to another one. */
  private async findBySequel(entry: AnimeFacts): Promise<string | null> {
    if (entry.format === 'MOVIE') return null;
    const { ids, facts, seerr } = this.deps;
    const seen = new Set([entry.id]);
    const tried = new Set<string>();
    let around = [entry];
    for (let step = 0; step < MAX_STEPS && around.length > 0; step += 1) {
      const next = around
        .flatMap(({ relations }) => relations)
        .filter(({ id, type }) => (type === 'SEQUEL' || type === 'PREQUEL' || (type === 'PARENT' && isExtra(entry.format))) && !seen.has(id))
        .map(({ id }) => id);
      next.forEach((id) => seen.add(id));
      for (const key of new Set(next.map((id) => ids.findTitle(id)))) {
        if (!key?.startsWith('tv:') || tried.has(key)) continue;
        tried.add(key);
        const detail = await seerr.getMediaDetail('tv', Number(key.slice(3)));
        if (detail && findStart(detail.episodes, entry)) return key;
      }
      await facts.refresh(next);
      around = next.flatMap((id) => facts.get(id) ?? []);
    }
    return null;
  }

  /** The series a new season or special goes on with. Nobody lists its episodes yet. */
  private async findByPrequel(entry: AnimeFacts): Promise<AnimeLink | null> {
    if (!isNew(entry) || entry.format === 'MOVIE') return null;
    const { ids, facts } = this.deps;
    const seen = new Set([entry.id]);
    let before = [entry];
    for (let step = 0; step < MAX_STEPS && before.length > 0; step += 1) {
      const next = before
        .flatMap(({ relations }) => relations)
        .filter(({ id, type }) => (type === 'PREQUEL' || (type === 'PARENT' && isExtra(entry.format))) && !seen.has(id))
        .map(({ id }) => id);
      next.forEach((id) => seen.add(id));
      // A movie can be in between
      const key = next.map((id) => ids.findTitle(id)).find((title) => title?.startsWith('tv:'));
      if (key) return { key, source: 'prequel' };
      await facts.refresh(next);
      before = next.flatMap((id) => facts.get(id) ?? []);
    }
    return null;
  }

  /** The same name and year, and only when nothing else has them. */
  private async findByName(entry: AnimeFacts): Promise<AnimeLink | null> {
    const names = [entry.native, entry.romaji, entry.title].flatMap((name) => normalizeTitle(name ?? '') || []);
    const year = entry.startDate.slice(0, 4);
    const search = entry.native ?? entry.romaji ?? entry.title;
    if (!year || !search) return null;
    const kind = entry.format === 'MOVIE' ? 'movie' : 'tv';
    const { items } = await this.deps.seerr.search(search);
    const same = items.filter(
      ({ format, title, originalTitle = '', releaseDate }) =>
        (format === 'movie' || format === 'anime-movie' ? 'movie' : 'tv') === kind &&
        releaseDate?.startsWith(year) &&
        [title, originalTitle].some((name) => names.includes(normalizeTitle(name)))
    );
    return same.length === 1 ? { key: `${kind}:${same[0].tmdbId}`, source: 'name' } : null;
  }

  private save(): void {
    try {
      writeJsonFile(this.filePath, Object.fromEntries(this.saved));
    } catch (err) {
      console.error('[anime links] could not save:', err);
    }
  }
}
