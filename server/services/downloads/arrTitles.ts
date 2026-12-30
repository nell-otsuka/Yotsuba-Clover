import { KeyedQueue } from '../../utils/keyedQueue.js';
import { mapLimit } from '../../utils/mapLimit.js';
import { DEFAULT_LANGUAGE, getLanguage } from '../../utils/languages.js';
import { sleep } from '../../utils/sleep.js';
import { arrRequest, isMovieFormat } from '../arrRequest.js';
import type { ArrSource } from '../arrRequest.js';
import type { SeerrClient } from '../seerrClient.js';
import type { ServiceKeyLoader } from '../serviceKeyLoader.js';
import {
  buildSeriesKnownNames,
  enrichMovieAnimeNames,
  lookupSeriesToAdd,
  matchAnimeEntriesToSeries,
  resolveFolderChoice,
  selectSeriesSpecials,
  uniqueTitles,
} from './arrTitleHelpers.js';
import type { ArrRecord, ArrRequester } from './arrTitleHelpers.js';
import type { KnownTitle } from './releaseName.js';
import { shortName } from './specials.js';
import type { Special } from './specials.js';
import { findAnimeNames, isOva } from './titleNames.js';
import type { AnimeName } from './titleNames.js';
import { waitUntilLoaded } from './arrLoading.js';
import type { SeriesNumbers } from '../seriesNumbers.js';

const REQUEST_TIMEOUT_MS = 30_000;
const NEW_SERIES_WAIT_MS = 30_000;
/** For a series that may really have none, because nobody listed them so far. */
const NEW_EPISODES_WAIT_MS = 10_000;
/** AniList only answers a few questions a minute. */
const MAX_OWN_NAMES = 6;
const NAMES_AT_ONCE = 3;

export interface DownloadTarget {
  tmdbId: number;
  format: string;
  title: string;
  poster?: string;
  /** Where it is saved when it is new. Without one, the usual place. */
  folder?: string;
  /** Which AniList entry it was started for. */
  entryId?: number;
}

export interface ArrEpisode {
  id: number;
  seasonNumber: number;
  episodeNumber: number;
  title?: string;
  absoluteEpisodeNumber?: number;
  airDate?: string;
  airDateUtc?: string;
  hasFile: boolean;
  episodeFileId: number;
  monitored?: boolean;
}

/** What has to be known about a title to recognise its releases. */
export interface TitleInfo {
  source: ArrSource;
  title: string;
  year: number;
  anime: boolean;
  /** The original language is the chosen subtitle language, so nobody needs subtitles. */
  inOwnLanguage: boolean;
  subtitleLanguage: string;
  names: KnownTitle[];
  /** The main title and, for anime, the romanized one. */
  searchNames: string[];
  /** Missing for a movie that is not in Radarr yet. */
  arrId?: number;
  /** Empty for movies. */
  episodes: ArrEpisode[];
  /** True when the series was only added to read release names. */
  added: boolean;
  /** The title itself is an OVA, so its releases may say so. */
  isOva?: boolean;
}

export interface ParsedRelease {
  series?: { id: number };
  episodes?: { id: number; seasonNumber: number; episodeNumber: number }[];
  parsedEpisodeInfo?: {
    seriesTitle?: string;
    seasonNumber: number;
    episodeNumbers: number[];
    absoluteEpisodeNumbers: number[];
    fullSeason: boolean;
    special: boolean;
  };
  parsedMovieInfo?: { movieTitles?: string[]; year?: number };
  languages?: { name: string }[];
  customFormatScore?: number;
}

/** Adds titles to Sonarr and Radarr without monitoring them, and tells what they know about them. */
export class ArrTitles {
  /** Two seasons of a new series can start at the same time. */
  private readonly adding = new Map<number, Promise<{ id: number; added: boolean }>>();
  private readonly apiRequest: ArrRequester = (source, path, opts) => this.request(source, path, opts);
  private readonly movieQueue = new KeyedQueue();

  constructor(
    private readonly urls: Record<ArrSource, string>,
    private readonly keyLoader: ServiceKeyLoader,
    private readonly seerr: SeerrClient,
    private readonly numbers: SeriesNumbers,
    readonly getSubtitleLanguage: () => string = () => DEFAULT_LANGUAGE
  ) {}

  /** Which of the two this host uses. */
  get sources(): ArrSource[] {
    return (['sonarr', 'radarr'] as const).filter((source) => this.urls[source]);
  }

  request<T = unknown>(
    source: ArrSource,
    path: string,
    opts: { method?: string; body?: unknown; signal?: AbortSignal; timeoutMs?: number } = {}
  ): Promise<T> {
    const apiKey = this.keyLoader.getKeys()[source];
    const service = source === 'sonarr' ? 'Sonarr' : 'Radarr';
    if (!apiKey) throw new Error(`${service} is not connected`);
    return arrRequest<T>(`${this.urls[source]}/api/v3/${path}`, apiKey, {
      ...opts,
      service,
      timeoutMs: opts.timeoutMs ?? REQUEST_TIMEOUT_MS,
    });
  }

  parse(source: ArrSource, name: string): Promise<ParsedRelease> {
    return this.request(source, `parse?title=${encodeURIComponent(name)}`);
  }

  describe(target: DownloadTarget): Promise<TitleInfo> {
    return isMovieFormat(target.format) ? this.describeMovie(target) : this.describeSeries(target);
  }

  private describeLanguage(record: ArrRecord) {
    const subtitleLanguage = this.getSubtitleLanguage();
    // Sonarr and Radarr can add a country: "Portuguese (Brazil)"
    const [original] = (record.originalLanguage?.name ?? '').split(' (');
    return { subtitleLanguage, inOwnLanguage: original === getLanguage(subtitleLanguage).name };
  }

  private async describeMovie(target: DownloadTarget): Promise<TitleInfo> {
    const [movie, existing] = await Promise.all([
      this.request<ArrRecord>('radarr', `movie/lookup/tmdb?tmdbId=${target.tmdbId}`),
      this.findExisting('radarr', target.tmdbId),
    ]);
    const anime = target.format === 'anime-movie';
    const names = [movie.title, movie.originalTitle, ...(movie.alternateTitles ?? []).map((t) => t.title)];
    const { romanized, own } = anime
      ? await enrichMovieAnimeNames(names, movie.originalTitle || movie.title)
      : { romanized: [], own: [] };
    return {
      source: 'radarr',
      title: movie.title,
      year: movie.year,
      anime,
      ...this.describeLanguage(movie),
      names: uniqueTitles(names.map((title) => ({ title: title ?? '', season: null }))),
      searchNames: [movie.title, ...romanized],
      arrId: existing?.id,
      episodes: [],
      added: false,
      isOva: own.length > 0 && own.every(isOva),
    };
  }

  private async loadOrCreateSeries(
    target: DownloadTarget
  ): Promise<{ series: ArrRecord; arrId: number; added: boolean; episodes: ArrEpisode[] }> {
    const existing = await this.findExisting('sonarr', target.tmdbId);
    const created = existing ? null : await this.addSeriesOnce(target);
    const arrId = existing?.id ?? created!.id;
    const added = Boolean(created?.added);
    let episodes: ArrEpisode[];
    try {
      episodes = await this.waitForEpisodes(arrId);
    } catch (err) {
      if (added) await this.removeUnused(arrId).catch(() => {});
      throw err;
    }
    const series = existing ?? (await this.request<ArrRecord>('sonarr', `series/${arrId}`));
    return { series, arrId, added, episodes };
  }

  private async describeSeries(target: DownloadTarget): Promise<TitleInfo> {
    const { series, arrId, added, episodes } = await this.loadOrCreateSeries(target);
    const anime = target.format === 'anime-series';
    const names = buildSeriesKnownNames(series, target.title);
    const other = names.slice(2).find((n) => n.season === null);
    const { found: romanized, own } = anime
      ? await this.findRomanizedNames(target, names, episodes)
      : { found: [], own: [] };
    names.push(...romanized);
    const second = romanized.find((n) => n.season === null) ?? other;

    return {
      source: 'sonarr',
      title: series.title,
      year: series.year,
      anime,
      ...this.describeLanguage(series),
      names: uniqueTitles(names),
      searchNames: anime && second ? [series.title, second.title] : [series.title],
      arrId,
      episodes,
      added,
      isOva: own.length > 0 && own.every(isOva),
    };
  }

  /**
   * What tells specials of a series from the others. Leaves out those that Sonarr does not know
   * under this number, unless none is left.
   */
  async describeSpecials(
    target: DownloadTarget,
    info: TitleInfo,
    numbers: number[]
  ): Promise<Special[]> {
    const [detail, series] = await Promise.all([
      this.seerr.getMediaDetail('tv', target.tmdbId).catch(() => null),
      info.anime ? this.findEntries(target).catch(() => []) : [],
    ]);
    // Some have a name of their own on AniList, which does not turn up with the series
    const ownNames = numbers.flatMap((number) => {
      const episode = info.episodes.find((e) => e.seasonNumber === 0 && e.episodeNumber === number);
      return (episode?.title && shortName(episode.title, info)) || [];
    });
    const own: AnimeName[][] = [];
    if (info.anime) {
      await mapLimit([...new Set(ownNames)].slice(0, MAX_OWN_NAMES), NAMES_AT_ONCE, async (name) => {
        own.push(await findAnimeNames(name).catch(() => []));
      });
    }
    const entries = [
      ...new Map([...series, ...own.flat()].map((entry) => [entry.id, entry])).values(),
    ];
    return selectSeriesSpecials(info, numbers, entries, detail);
  }

  private async findEntries(target: DownloadTarget): Promise<AnimeName[]> {
    const original = await this.seerr.getOriginalTitle(target.tmdbId).catch(() => null);
    return findAnimeNames(original || target.title);
  }

  private async findRomanizedNames(
    target: DownloadTarget,
    names: KnownTitle[],
    episodes: ArrEpisode[]
  ): Promise<{ found: KnownTitle[]; own: AnimeName[] }> {
    const original = await this.seerr.getOriginalTitle(target.tmdbId).catch(() => null);
    const entries = await findAnimeNames(original || target.title).catch(() => [] as AnimeName[]);
    return matchAnimeEntriesToSeries(entries, names, original, episodes);
  }

  async findExisting(source: ArrSource, tmdbId: number): Promise<ArrRecord | undefined> {
    if (source === 'radarr') {
      const found = await this.request<ArrRecord[]>('radarr', `movie?tmdbId=${tmdbId}`);
      return found.find((t) => t.tmdbId === tmdbId);
    }
    return (await this.listSeries<ArrRecord>()).find((t) => t.tmdbId === tmdbId);
  }

  /** Every series, with the id that the app goes by. */
  async listSeries<Series extends { tmdbId?: number; tvdbId?: number }>(): Promise<Series[]> {
    return this.numbers.fill(await this.request<Series[]>('sonarr', 'series'));
  }

  /** Sonarr may not have the episodes of a new one yet. */
  async findOrAddSeries(target: DownloadTarget): Promise<number> {
    const existing = await this.findExisting('sonarr', target.tmdbId);
    if (existing) return existing.id;
    const { id } = await this.addSeriesOnce(target);
    await waitUntilLoaded(this.apiRequest, 'sonarr', id, true);
    await this.waitForEpisodes(id, NEW_EPISODES_WAIT_MS).catch(() => {});
    return id;
  }

  private addSeriesOnce(target: DownloadTarget): Promise<{ id: number; added: boolean }> {
    const running = this.adding.get(target.tmdbId);
    if (running) return running.then((result) => ({ id: result.id, added: false }));
    const adding = this.addSeries(target).finally(() => this.adding.delete(target.tmdbId));
    this.adding.set(target.tmdbId, adding);
    return adding;
  }

  private async addSeries(target: DownloadTarget): Promise<{ id: number; added: boolean }> {
    const resolved = await lookupSeriesToAdd(this.apiRequest, this.numbers, target);
    if ('existingId' in resolved) return { id: resolved.existingId, added: false };
    const { lookup } = resolved;
    const anime = target.format === 'anime-series';
    const settings = await this.seerr.getSeriesDefaults(anime).catch(() => null);
    const folder = await this.chooseFolder('sonarr', anime, settings, target.folder);
    const added = await this.request<ArrRecord>('sonarr', 'series', {
      method: 'POST',
      body: {
        ...lookup,
        ...folder,
        seriesType: settings?.seriesType ?? (anime ? 'anime' : 'standard'),
        seasonFolder: settings?.seasonFolder ?? true,
        monitored: false,
        monitorNewItems: 'none',
        seasons: lookup.seasons?.map((s) => ({ ...s, monitored: false })),
        addOptions: {
          monitor: 'none',
          searchForMissingEpisodes: false,
          searchForCutoffUnmetEpisodes: false,
        },
      },
    });
    return { id: added.id, added: true };
  }

  addMovie(target: DownloadTarget): Promise<number> {
    return this.movieQueue.run(String(target.tmdbId), async () => {
      const existing = await this.findExisting('radarr', target.tmdbId);
      if (existing) return existing.id;
      const lookup = await this.request<ArrRecord>('radarr', `movie/lookup/tmdb?tmdbId=${target.tmdbId}`);
      const settings = await this.seerr.getMovieDefaults().catch(() => null);
      const folder = await this.chooseFolder(
        'radarr',
        target.format === 'anime-movie',
        settings,
        target.folder
      );
      const added = await this.request<ArrRecord>('radarr', 'movie', {
        method: 'POST',
        body: {
          ...lookup,
          ...folder,
          minimumAvailability: settings?.minimumAvailability ?? 'released',
          monitored: false,
          addOptions: { monitor: 'none', searchForMovie: false },
        },
      });
      return added.id;
    });
  }

  private async chooseFolder(
    source: ArrSource,
    anime: boolean,
    defaults: { rootFolderPath: string; qualityProfileId: number } | null,
    ownFolder?: string
  ): Promise<{ rootFolderPath: string; qualityProfileId: number }> {
    const [folders, profiles, titles] = await Promise.all([
      this.request<{ path: string }[]>(source, 'rootfolder'),
      this.request<{ id: number; name: string }[]>(source, 'qualityprofile'),
      this.request<ArrRecord[]>(source, source === 'radarr' ? 'movie' : 'series'),
    ]);
    return resolveFolderChoice({
      source,
      anime,
      defaults,
      ownFolder,
      seerrIsOn: this.seerr.isOn,
      folders,
      profiles,
      titles,
    });
  }

  /** The folders titles can be saved in. */
  async listFolders(source: ArrSource): Promise<string[]> {
    if (!this.sources.includes(source)) return [];
    const folders = await this.request<{ path: string }[]>(source, 'rootfolder');
    return folders.map(({ path }) => path);
  }

  /** Sonarr loads the episodes of a new series in the background. */
  private async waitForEpisodes(seriesId: number, waitMs = NEW_SERIES_WAIT_MS): Promise<ArrEpisode[]> {
    const deadline = Date.now() + waitMs;
    for (;;) {
      const episodes = await this.getEpisodes(seriesId);
      if (episodes.length > 0) return episodes;
      if (Date.now() > deadline) throw new Error('Sonarr does not know any episodes of this series');
      await sleep(500);
    }
  }

  getEpisodes(seriesId: number): Promise<ArrEpisode[]> {
    return this.request('sonarr', `episode?seriesId=${seriesId}`);
  }

  /** Removes a series again that was only added to read release names. */
  async removeUnused(seriesId: number): Promise<void> {
    const [series, episodes] = await Promise.all([
      this.request<ArrRecord>('sonarr', `series/${seriesId}`),
      this.getEpisodes(seriesId),
    ]);
    if (series.monitored || episodes.some((e) => e.hasFile || e.monitored) || series.seasons?.some((s) => s.monitored)) return;
    await this.request('sonarr', `series/${seriesId}?deleteFiles=false`, { method: 'DELETE' });
  }
}
