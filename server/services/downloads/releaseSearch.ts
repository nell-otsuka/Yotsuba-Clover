import { mapLimit } from '../../utils/mapLimit.js';
import { withoutAddedSeason } from './releaseName.js';
import type { ArrTitles, DownloadTarget, TitleInfo } from './arrTitles.js';
import type { IndexerResult, ProwlarrClient } from './prowlarrClient.js';
import type { Special } from './specials.js';
import { holdsSeason, listAiredSeasons, readRelease } from './releaseReader.js';
import type { Release, SeasonChoice } from './releaseReader.js';

const REMEMBER_MS = 5 * 60_000;
const PARSE_AT_ONCE = 8;
const MAX_QUERIES = 5;

export interface SearchSite {
  name: string;
  state: 'searching' | 'done' | 'failed';
}

export interface SearchState {
  releases: Release[];
  sites: SearchSite[];
  finished: boolean;
}

export interface FinishedSearch extends SearchState {
  info: TitleInfo;
}

interface FoundRelease {
  release: Release;
  result: IndexerResult;
}

interface IndexerSearchContext {
  queries: string[];
  info: TitleInfo;
  season: SeasonChoice;
  specials: Special[] | undefined;
  signal: AbortSignal | undefined;
  seen: Set<string>;
  found: Map<string, FoundRelease>;
  update: () => void;
}

/** Asks every site for a title at the same time and keeps only what belongs to it. */
export class ReleaseSearch {
  private readonly finished = new Map<string, { at: number; search: FinishedSearch }>();
  private readonly results = new Map<string, { at: number } & FoundRelease>();

  constructor(
    private readonly prowlarr: ProwlarrClient,
    private readonly titles: ArrTitles,
    private readonly onSeriesAdded: (seriesId: number) => void
  ) {}

  async search(
    target: DownloadTarget,
    season: SeasonChoice,
    opts: {
      signal?: AbortSignal;
      fresh?: boolean;
      /** The specials that are wanted, when the season is 0. */
      specials?: number[];
      onUpdate?: (state: SearchState, info: TitleInfo) => void;
    } = {}
  ): Promise<FinishedSearch> {
    const key = [
      target.format,
      target.tmdbId,
      season,
      opts.specials?.join(',') ?? '',
      this.titles.getSubtitleLanguage(),
    ].join(':');
    this.forgetOld();
    const remembered = this.finished.get(key);
    if (remembered && !opts.fresh) return remembered.search;

    const [indexers, info] = await Promise.all([
      this.prowlarr.getIndexers(),
      this.describe(target),
    ]);
    if (indexers.length === 0) throw new Error('No torrent sites are set up in Prowlarr');
    const specials = opts.specials && (await this.titles.describeSpecials(target, info, opts.specials));

    const found = new Map<string, FoundRelease>();
    const sites: SearchSite[] = indexers.map(({ name }) => ({ name, state: 'searching' }));
    const state = (finished: boolean): SearchState => ({
      releases: [...found.values()].map((f) => f.release),
      sites: sites.map((s) => ({ ...s })),
      finished,
    });
    const update = () => {
      if (!opts.signal?.aborted) opts.onUpdate?.(state(false), info);
    };
    update();

    const ctx: IndexerSearchContext = {
      queries: specials ? buildSpecialQueries(info, specials) : buildQueries(info, season),
      info,
      season,
      specials,
      signal: opts.signal,
      seen: new Set<string>(),
      found,
      update,
    };
    await Promise.all(
      indexers.map((indexer, i) => this.searchIndexer(indexer, sites[i], ctx))
    );

    const search: FinishedSearch = { ...state(true), info };
    if (sites.every((s) => s.state === 'done')) this.finished.set(key, { at: Date.now(), search });
    return search;
  }

  private async searchIndexer(
    indexer: { id: number; name: string },
    site: SearchSite,
    ctx: IndexerSearchContext
  ): Promise<void> {
    const since = Date.now() - 1000;
    const outcomes = await Promise.allSettled(
      ctx.queries.map((query) => this.runIndexerQuery(indexer.id, query, ctx))
    );
    ctx.signal?.throwIfAborted();
    const failed =
      (outcomes.length > 0 && outcomes.every((o) => o.status === 'rejected')) ||
      (await this.prowlarr.hasFailedSince(indexer.id, since).catch(() => false));
    site.state = failed ? 'failed' : 'done';
    ctx.update();
  }

  private async runIndexerQuery(
    indexerId: number,
    query: string,
    ctx: IndexerSearchContext
  ): Promise<void> {
    const results = await this.prowlarr.search(query, {
      indexerId,
      movie: ctx.info.source === 'radarr',
      anime: ctx.info.anime,
      signal: ctx.signal,
    });
    const fresh = results.filter((r) => !ctx.seen.has(r.guid) && ctx.seen.add(r.guid));
    if (fresh.length === 0) return;
    await mapLimit(fresh, PARSE_AT_ONCE, async (result) => {
      const name = ctx.info.source === 'radarr' ? withoutAddedSeason(result.title) : result.title;
      const release = readRelease(
        result,
        await this.titles.parse(ctx.info.source, name),
        ctx.info,
        ctx.specials
      );
      if (!release || (!ctx.specials && !holdsSeason(release, ctx.season, ctx.info))) return;
      const known = ctx.found.get(release.id);
      if (known && known.release.seeders >= release.seeders) return;
      ctx.found.set(release.id, { release, result });
      this.results.set(resultKey(release.id, ctx.season), { at: Date.now(), release, result });
    });
    ctx.update();
  }

  async describe(target: DownloadTarget): Promise<TitleInfo> {
    const info = await this.titles.describe(target);
    if (info.added && info.arrId) this.onSeriesAdded(info.arrId);
    return info;
  }

  /** A release that a recent search found. */
  findRelease(releaseId: string, season: SeasonChoice): Release | undefined {
    return this.results.get(resultKey(releaseId, season))?.release;
  }

  /** The links stay on the server, because they contain the key of Prowlarr. */
  findResult(releaseId: string, season: SeasonChoice): IndexerResult | undefined {
    return this.results.get(resultKey(releaseId, season))?.result;
  }

  private forgetOld(): void {
    const now = Date.now();
    for (const [key, { at }] of this.finished) if (now - at > REMEMBER_MS) this.finished.delete(key);
    for (const [id, { at }] of this.results) if (now - at > 12 * REMEMBER_MS) this.results.delete(id);
  }
}

/** The same release is read in another way for its specials. */
const resultKey = (releaseId: string, season: SeasonChoice) =>
  season === 0 ? `specials:${releaseId}` : releaseId;

const clean = (title: string) =>
  title.replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const isLatin = (title: string) => /^[\p{Script=Latin}\p{N}\p{P}\p{S}\s]+$/u.test(title);

function listGeneralNames(info: TitleInfo): string[] {
  const latin = info.searchNames.filter(isLatin).map(clean).filter(Boolean).slice(0, 3);
  return latin.length > 0 ? latin : info.searchNames.map(clean).filter(Boolean).slice(0, 1);
}

/** Specials are named after themselves, or only said to be an OVA or a special. */
export function buildSpecialQueries(info: TitleInfo, specials: Special[]): string[] {
  const general = listGeneralNames(info);
  const holdsSeries = (name: string) =>
    general.some((g) => name.toLowerCase().includes(g.toLowerCase()));
  const count = new Map<string, number>();
  for (const { title } of specials.flatMap((s) => s.names).filter((n) => isLatin(n.title))) {
    const name = clean(title);
    const query = holdsSeries(name) || !general[0] ? name : `${general[0]} ${name}`;
    count.set(query, (count.get(query) ?? 0) + 1);
  }
  // A name that several of them share finds more at once
  const own = [...count].sort(([, a], [, b]) => b - a).map(([query]) => query);
  const main = general.at(-1);
  const [only] = specials.length === 1 ? specials : [];
  const number = only ? `E${pad(only.episode.episodeNumber)}` : '';
  return unique([
    ...own.slice(0, only ? 3 : 2),
    ...general.slice(0, only ? 2 : 1).map((g) => `${g} OVA`),
    ...(main ? [`${main} S00${number}`, `${main} Specials`] : []),
  ]);
}

export function buildQueries(info: TitleInfo, season: SeasonChoice): string[] {
  const general = listGeneralNames(info);
  if (season === null) {
    const withYear = general.length > 0 && info.year > 0 ? [`${general[0]} ${info.year}`] : [];
    return unique([...general, ...withYear]);
  }

  if (season === 'all') {
    const last = Math.max(...listAiredSeasons(info.episodes), 1);
    const [main] = general;
    return main ? unique([...general.slice(0, 2), `${main} S01-S${pad(last)}`, `${main} Complete`]) : [];
  }

  const own = info.names
    .filter((n) => n.season === season && isLatin(n.title))
    .map((n) => clean(n.title))
    .filter(Boolean)
    .slice(0, 2);
  const numbered = general.slice(0, 2).map((t) => `${t} S${pad(season)}`);
  return unique([...general.slice(0, 2), ...own, ...numbered]);
}

const pad = (season: number) => String(season).padStart(2, '0');

function unique(queries: string[]): string[] {
  const seen = new Set<string>();
  return queries
    .filter((q) => q && !seen.has(q.toLowerCase()) && seen.add(q.toLowerCase()))
    .slice(0, MAX_QUERIES);
}
