import { KeyedQueue } from '../../utils/keyedQueue.js';
import { mapLimit } from '../../utils/mapLimit.js';
import { DEFAULT_LANGUAGE, getLanguage } from '../../utils/languages.js';
import { arrRequest, ArrSource, isMovieFormat } from '../arrRequest.js';
import { SeerrClient } from '../seerrClient.js';
import { ServiceKeyLoader } from '../serviceKeyLoader.js';
import { KnownTitle, normalizeTitle } from './releaseName.js';
import { describeSpecial, shortName, Special } from './specials.js';
import { AnimeName, findAnimeNames, isOva, startedTogether } from './titleNames.js';

const REQUEST_TIMEOUT_MS = 30_000;
const NEW_SERIES_WAIT_MS = 30_000;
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

interface ArrRecord {
  id: number;
  title: string;
  originalTitle?: string;
  originalLanguage?: { name: string };
  year: number;
  path?: string;
  tmdbId?: number;
  tvdbId?: number;
  qualityProfileId: number;
  seasons?: { seasonNumber: number; monitored: boolean }[];
  alternateTitles?: { title: string; seasonNumber?: number; sceneSeasonNumber?: number }[];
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

function guessFolder(
  folders: { path: string }[],
  profiles: { id: number }[],
  titles: ArrRecord[],
  anime: boolean
): { rootFolderPath: string; qualityProfileId: number } {
  const isIn = (folder: string) => titles.filter((t) => t.path?.startsWith(folder));
  const fitting = folders.filter((f) => /anime/i.test(f.path) === anime);
  const [{ path }] = (fitting.length > 0 ? fitting : [...folders]).sort(
    (a, b) => isIn(b.path).length - isIn(a.path).length
  );
  const neighbours = isIn(path);
  const used = (neighbours.length > 0 ? neighbours : titles).map((t) => t.qualityProfileId);
  const uses = (id: number) => used.filter((u) => u === id).length;
  const [profile] = [...profiles].sort((a, b) => uses(b.id) - uses(a.id));
  return { rootFolderPath: path, qualityProfileId: profile.id };
}

/** Adds titles to Sonarr and Radarr without monitoring them, and tells what they know about them. */
export class ArrTitles {
  /** Two seasons of a new series can start at the same time. */
  private readonly adding = new Map<number, Promise<{ id: number; added: boolean }>>();
  private readonly movieQueue = new KeyedQueue();

  constructor(
    private readonly urls: Record<ArrSource, string>,
    private readonly keyLoader: ServiceKeyLoader,
    private readonly seerr: SeerrClient,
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
    const romanized: string[] = [];
    const own: AnimeName[] = [];
    if (anime) {
      const search = movie.originalTitle || movie.title;
      for (const entry of await findAnimeNames(search).catch(() => [])) {
        if (!sharesTitle(entry.titles, names)) continue;
        names.push(...entry.titles);
        romanized.push(entry.titles[0]);
        own.push(entry);
      }
    }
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

  private async describeSeries(target: DownloadTarget): Promise<TitleInfo> {
    const existing = await this.findExisting('sonarr', target.tmdbId);
    const created = existing ? null : await this.addSeriesOnce(target);
    const arrId = existing?.id ?? created!.id;
    const isAdded = Boolean(created?.added);
    let episodes: ArrEpisode[];
    try {
      episodes = await this.waitForEpisodes(arrId);
    } catch (err) {
      if (isAdded) {
        await this.removeUnused(arrId).catch(() => {});
      }
      throw err;
    }
    const series = existing ?? (await this.request<ArrRecord>('sonarr', `series/${arrId}`));
    const anime = target.format === 'anime-series';

    const names: KnownTitle[] = [{ title: series.title, season: null }, { title: target.title, season: null }];
    for (const { title, seasonNumber, sceneSeasonNumber } of series.alternateTitles ?? []) {
      const season = seasonNumber ?? sceneSeasonNumber ?? -1;
      names.push({ title, season: season > 0 ? season : null });
    }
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
      added: isAdded,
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
    let refusal = 'Sonarr does not know this special';
    const specials = numbers.flatMap((number) => {
      const special = describeSpecial(info, number, entries);
      if (!special) return [];
      // Seerr can number specials like TMDB, and then the same number is another special
      const shown = detail?.episodes.find((e) => e.season === 0 && e.number === number);
      const { airDate, title } = special.episode;
      const isOther =
        shown?.airDate &&
        airDate &&
        !startedTogether(shown.airDate, airDate) &&
        normalizeTitle(shown.title) !== normalizeTitle(title ?? '');
      if (!isOther) return [special];
      refusal =
        'Sonarr has another special at this number. Set the metadata in Seerr to TheTVDB.';
      return [];
    });
    if (specials.length === 0) throw new Error(refusal);
    return specials;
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
    const general = [...names.filter((n) => n.season === null).map((n) => n.title), original ?? ''];
    const entries = await findAnimeNames(original || target.title).catch(() => [] as AnimeName[]);
    const found: KnownTitle[] = [];
    const own: AnimeName[] = [];
    const seasonEntries: AnimeName[] = [];
    for (const entry of entries) {
      if (sharesTitle(entry.titles, general)) {
        own.push(entry);
        general.push(...entry.titles);
        found.push(...entry.titles.map((title) => ({ title, season: null })));
      } else if (!isOva(entry)) {
        seasonEntries.push(entry);
      }
    }
    for (const { titles, startDate } of seasonEntries) {
      const started = episodes.find(
        (e) => e.episodeNumber === 1 && e.seasonNumber > 0 && startedTogether(e.airDate, startDate)
      );
      if (!started || !sharesTitleFamily(titles, general)) continue;
      found.push(...titles.map((title) => ({ title, season: started.seasonNumber })));
    }
    return { found, own };
  }

  async findExisting(source: ArrSource, tmdbId: number): Promise<ArrRecord | undefined> {
    if (source === 'radarr') {
      const found = await this.request<ArrRecord[]>('radarr', `movie?tmdbId=${tmdbId}`);
      return found.find((t) => t.tmdbId === tmdbId);
    }
    const all = await this.request<ArrRecord[]>('sonarr', 'series');
    return all.find((t) => t.tmdbId === tmdbId);
  }

  private addSeriesOnce(target: DownloadTarget): Promise<{ id: number; added: boolean }> {
    const running = this.adding.get(target.tmdbId);
    if (running) return running.then((result) => ({ id: result.id, added: false }));
    const adding = this.addSeries(target).finally(() => this.adding.delete(target.tmdbId));
    this.adding.set(target.tmdbId, adding);
    return adding;
  }

  private async addSeries(target: DownloadTarget): Promise<{ id: number; added: boolean }> {
    const tvdbId = await this.seerr.getTvdbId(target.tmdbId).catch(() => null);
    let lookup: ArrRecord | undefined;
    if (tvdbId) {
      const known = (await this.request<ArrRecord[]>('sonarr', 'series')).find((s) => s.tvdbId === tvdbId);
      if (known) return { id: known.id, added: false };
      [lookup] = await this.request<ArrRecord[]>('sonarr', `series/lookup?term=tvdb:${tvdbId}`);
    } else {
      const matches = await this.request<ArrRecord[]>(
        'sonarr',
        `series/lookup?term=tmdb:${target.tmdbId}`
      );
      lookup =
        matches.find((m) => m.tmdbId === target.tmdbId) ??
        (matches.length === 1 && !matches[0].tmdbId ? matches[0] : undefined);
      if (!lookup) throw new Error('This series is not on TVDB, so Sonarr cannot add it');
      if (lookup.tvdbId) {
        const known = (await this.request<ArrRecord[]>('sonarr', 'series')).find(
          (s) => s.tvdbId === lookup!.tvdbId
        );
        if (known) return { id: known.id, added: false };
      }
    }
    if (!lookup) throw new Error('Sonarr could not find this series');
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

  /**
   * Without Seerr, new titles go where most of the others are. Seerr knows one movie folder, so
   * anime movies go to the folder with "anime" in its name, if any.
   */
  private async chooseFolder(
    source: ArrSource,
    anime: boolean,
    defaults: { rootFolderPath: string; qualityProfileId: number } | null,
    ownFolder?: string
  ): Promise<{ rootFolderPath: string; qualityProfileId: number }> {
    const serviceName = source === 'sonarr' ? 'Sonarr' : 'Radarr';
    const [folders, profiles, titles] = await Promise.all([
      this.request<{ path: string }[]>(source, 'rootfolder'),
      this.request<{ id: number; name: string }[]>(source, 'qualityprofile'),
      this.request<ArrRecord[]>(source, source === 'radarr' ? 'movie' : 'series'),
    ]);
    if (ownFolder) {
      const own = folders.find((f) => samePath(f.path, ownFolder));
      if (!own) throw new Error(`The folder "${ownFolder}" was not found in ${serviceName}`);
      if (profiles.length > 0) return guessFolder([own], profiles, titles, anime);
    }
    const isAnime = (text: string) => /anime/i.test(text);
    if (!this.seerr.isOn && folders.length > 0 && profiles.length > 0) {
      return guessFolder(folders, profiles, titles, anime);
    }
    const animeFolder = anime && source === 'radarr' ? folders.find((f) => isAnime(f.path)) : undefined;
    const wanted = defaults?.rootFolderPath
      ? folders.find((f) => samePath(f.path, defaults.rootFolderPath))
      : undefined;
    const rootFolderPath = (animeFolder ?? wanted)?.path;
    if (!rootFolderPath) {
      if (folders.length === 0) {
        throw new Error(`No media folder is set in ${serviceName}`);
      }
      throw new Error(
        defaults?.rootFolderPath
          ? `The default folder "${defaults.rootFolderPath}" was not found in ${serviceName}`
          : `No default media folder is configured in Seerr for ${serviceName}`
      );
    }
    const neighbour = animeFolder && titles.find((t) => t.path?.startsWith(animeFolder.path));
    const animeProfile = animeFolder && profiles.find((p) => isAnime(p.name));
    const defaultProfile = defaults?.qualityProfileId
      ? profiles.find((p) => p.id === defaults.qualityProfileId)
      : undefined;
    const qualityProfileId =
      neighbour?.qualityProfileId ?? (animeProfile ?? defaultProfile)?.id;
    if (!qualityProfileId) {
      if (profiles.length === 0) {
        throw new Error(`No quality profile is set in ${serviceName}`);
      }
      throw new Error(
        defaults?.qualityProfileId
          ? `The default quality profile (${defaults.qualityProfileId}) was not found in ${serviceName}`
          : `No default quality profile is configured in Seerr for ${serviceName}`
      );
    }
    return { rootFolderPath, qualityProfileId };
  }

  /** The folders titles can be saved in. */
  async listFolders(source: ArrSource): Promise<string[]> {
    if (!this.sources.includes(source)) return [];
    const folders = await this.request<{ path: string }[]>(source, 'rootfolder');
    return folders.map(({ path }) => path);
  }

  /** Sonarr loads the episodes of a new series in the background. */
  private async waitForEpisodes(seriesId: number): Promise<ArrEpisode[]> {
    const deadline = Date.now() + NEW_SERIES_WAIT_MS;
    for (;;) {
      const episodes = await this.getEpisodes(seriesId);
      if (episodes.length > 0) return episodes;
      if (Date.now() > deadline) throw new Error('Sonarr does not know any episodes of this series');
      await new Promise((resolve) => setTimeout(resolve, 500));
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
    if (episodes.some((e) => e.hasFile) || series.seasons?.some((s) => s.monitored)) return;
    await this.request('sonarr', `series/${seriesId}?deleteFiles=false`, { method: 'DELETE' });
  }
}

function samePath(a: string, b?: string): boolean {
  const clean = (path?: string) => path?.replace(/[\\/]+$/, '');
  return clean(a) === clean(b);
}

function sharesTitle(a: string[], b: (string | undefined)[]): boolean {
  const known = new Set(b.filter(Boolean).map((t) => normalizeTitle(t!)));
  return a.some((t) => known.has(normalizeTitle(t)));
}

const MIN_FAMILY_TITLE_LEN = 4;

/** Checks whether a season-level entry shares a recognizable title stem with known series titles. */
function sharesTitleFamily(a: string[], b: (string | undefined)[]): boolean {
  const known = b
    .filter(Boolean)
    .map((t) => normalizeTitle(t!))
    .filter((t) => t.length >= MIN_FAMILY_TITLE_LEN);
  const candidates = a.map(normalizeTitle).filter((t) => t.length >= MIN_FAMILY_TITLE_LEN);
  return candidates.some((c) => known.some((k) => c.includes(k) || k.includes(c)));
}

/** A title that also stands for one season is kept for the season only. */
function uniqueTitles(titles: KnownTitle[]): KnownTitle[] {
  const byName = new Map<string, KnownTitle>();
  for (const title of titles) {
    const key = normalizeTitle(title.title);
    if (key && (byName.get(key)?.season ?? null) === null) byName.set(key, title);
  }
  return [...byName.values()];
}
