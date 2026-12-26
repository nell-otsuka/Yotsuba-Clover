import { mapLimit } from '../../utils/mapLimit.js';
import { withoutAddedSeason } from './releaseName.js';
import { ArrTitles, DownloadTarget, TitleInfo } from './arrTitles.js';
import { IndexerResult, ProwlarrClient } from './prowlarrClient.js';
import { Special } from './specials.js';
import { holdsSeason, listAiredSeasons, readRelease, Release, SeasonChoice } from './releaseReader.js';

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
      /** The special that is wanted, when the season is 0. */
      special?: number;
      onUpdate?: (state: SearchState, info: TitleInfo) => void;
    } = {}
  ): Promise<FinishedSearch> {
    const key = [
      target.format,
      target.tmdbId,
      season,
      opts.special ?? '',
      this.titles.getSubtitleLanguage(),
    ].join(':');
    this.forgetOld();
    const remembered = this.finished.get(key);
    if (remembered && !opts.fresh) return remembered.search;

    const describePromise = this.titles.describe(target).then((described) => {
      if (described.added && described.arrId) this.onSeriesAdded(described.arrId);
      return described;
    });
    const [indexers, info] = await Promise.all([this.prowlarr.getIndexers(), describePromise]);
    if (indexers.length === 0) throw new Error('No torrent sites are set up in Prowlarr');
    const special =
      opts.special === undefined
        ? undefined
        : await this.titles.describeSpecial(target, info, opts.special);

    const found = new Map<string, FoundRelease>();
    const seen = new Set<string>();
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

    const queries = special ? buildSpecialQueries(info, special) : buildQueries(info, season);
    await Promise.all(
      indexers.map(async (indexer, i) => {
        const since = Date.now() - 1000;
        const outcomes = await Promise.allSettled(
          queries.map(async (query) => {
            const results = await this.prowlarr.search(query, {
              indexerId: indexer.id,
              movie: info.source === 'radarr',
              anime: info.anime,
              signal: opts.signal,
            });
            const fresh = results.filter((r) => !seen.has(r.guid) && seen.add(r.guid));
            if (fresh.length === 0) return;
            await mapLimit(fresh, PARSE_AT_ONCE, async (result) => {
              const name = info.source === 'radarr' ? withoutAddedSeason(result.title) : result.title;
              const release = readRelease(result, await this.titles.parse(info.source, name), info, special);
              if (!release || (!special && !holdsSeason(release, season, info))) return;
              const known = found.get(release.id);
              if (known && known.release.seeders >= release.seeders) return;
              found.set(release.id, { release, result });
              // What is known about its seasons stays, a special only needs the link
              if (!special || !this.results.has(release.id)) {
                this.results.set(release.id, { at: Date.now(), release, result });
              }
            });
            update();
          })
        );
        opts.signal?.throwIfAborted();
        const failed =
          (outcomes.length > 0 && outcomes.every((o) => o.status === 'rejected')) ||
          (await this.prowlarr.hasFailedSince(indexer.id, since).catch(() => false));
        sites[i].state = failed ? 'failed' : 'done';
        update();
      })
    );

    const search: FinishedSearch = { ...state(true), info };
    if (sites.every((s) => s.state === 'done')) this.finished.set(key, { at: Date.now(), search });
    return search;
  }

  /** A release that a recent search found. */
  findRelease(releaseId: string): Release | undefined {
    return this.results.get(releaseId)?.release;
  }

  /** The links stay on the server, because they contain the key of Prowlarr. */
  findResult(releaseId: string): IndexerResult | undefined {
    return this.results.get(releaseId)?.result;
  }

  private forgetOld(): void {
    const now = Date.now();
    for (const [key, { at }] of this.finished) if (now - at > REMEMBER_MS) this.finished.delete(key);
    for (const [id, { at }] of this.results) if (now - at > 12 * REMEMBER_MS) this.results.delete(id);
  }
}

const clean = (title: string) =>
  title.replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const isLatin = (title: string) => /^[\p{Script=Latin}\p{N}\p{P}\p{S}\s]+$/u.test(title);

function listGeneralNames(info: TitleInfo): string[] {
  const latin = info.searchNames.filter(isLatin).map(clean).filter(Boolean).slice(0, 3);
  return latin.length > 0 ? latin : info.searchNames.map(clean).filter(Boolean).slice(0, 1);
}

/** Specials are named after themselves, or only said to be an OVA or a special. */
export function buildSpecialQueries(info: TitleInfo, special: Special): string[] {
  const general = listGeneralNames(info);
  const holdsSeries = (name: string) =>
    general.some((g) => name.toLowerCase().includes(g.toLowerCase()));
  const own = special.names
    .filter((n) => isLatin(n.title))
    .map((n) => clean(n.title))
    .map((n) => (holdsSeries(n) || !general[0] ? n : `${general[0]} ${n}`));
  const main = general.at(-1);
  return unique([
    ...own.slice(0, 3),
    ...general.slice(0, 2).map((g) => `${g} OVA`),
    ...(main ? [`${main} S00E${pad(special.episode.episodeNumber)}`, `${main} Specials`] : []),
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
