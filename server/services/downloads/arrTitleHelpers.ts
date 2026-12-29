import type { ArrSource } from '../arrRequest.js';
import type { SeerrClient } from '../seerrClient.js';
import type { ArrEpisode, DownloadTarget, TitleInfo } from './arrTitles.js';
import { normalizeTitle } from './releaseName.js';
import type { KnownTitle } from './releaseName.js';
import { listParts, readPartNumber } from './seasonParts.js';
import { describeSpecial } from './specials.js';
import type { Special } from './specials.js';
import { findAnimeNames, isOva, startedTogether } from './titleNames.js';
import type { AnimeName } from './titleNames.js';

const MIN_FAMILY_TITLE_LEN = 4;

export type ArrRequester = <T = unknown>(
  source: ArrSource,
  path: string,
  opts?: { method?: string; body?: unknown; signal?: AbortSignal; timeoutMs?: number }
) => Promise<T>;

export interface ArrRecord {
  id: number;
  title: string;
  originalTitle?: string;
  originalLanguage?: { name: string };
  year: number;
  path?: string;
  tmdbId?: number;
  tvdbId?: number;
  qualityProfileId: number;
  monitored?: boolean;
  seasons?: { seasonNumber: number; monitored: boolean }[];
  alternateTitles?: { title: string; seasonNumber?: number; sceneSeasonNumber?: number }[];
}

export interface FolderChoiceInput {
  source: ArrSource;
  anime: boolean;
  defaults: { rootFolderPath: string; qualityProfileId: number } | null;
  ownFolder?: string;
  seerrIsOn: boolean;
  folders: { path: string }[];
  profiles: { id: number; name: string }[];
  titles: ArrRecord[];
}

function samePath(a: string, b?: string): boolean {
  const clean = (path?: string) => path?.replace(/[\\/]+$/, '');
  return clean(a) === clean(b);
}

function sharesTitle(a: string[], b: (string | undefined)[]): boolean {
  const known = new Set(b.filter(Boolean).map((t) => normalizeTitle(t!)));
  return a.some((t) => known.has(normalizeTitle(t)));
}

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
export function uniqueTitles(titles: KnownTitle[]): KnownTitle[] {
  const byName = new Map<string, KnownTitle>();
  for (const title of titles) {
    const key = normalizeTitle(title.title);
    if (key && (byName.get(key)?.season ?? null) === null) byName.set(key, title);
  }
  return [...byName.values()];
}

export function buildSeriesKnownNames(series: ArrRecord, targetTitle: string): KnownTitle[] {
  const names: KnownTitle[] = [
    { title: series.title, season: null },
    { title: targetTitle, season: null },
  ];
  for (const { title, seasonNumber, sceneSeasonNumber } of series.alternateTitles ?? []) {
    const season = seasonNumber ?? sceneSeasonNumber ?? -1;
    names.push({ title, season: season > 0 ? season : null });
  }
  return names;
}

function startsPart({ seasonNumber, episodeNumber }: ArrEpisode, episodes: ArrEpisode[]): boolean {
  return listParts(episodes, seasonNumber).some((part) => part.from === episodeNumber);
}

export function matchAnimeEntriesToSeries(
  entries: AnimeName[],
  names: KnownTitle[],
  original: string | null,
  episodes: ArrEpisode[]
): { found: KnownTitle[]; own: AnimeName[] } {
  const general = [...names.filter((n) => n.season === null).map((n) => n.title), original ?? ''];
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
  for (const { titles, startDate, format } of seasonEntries) {
    const isPart = format === 'TV' || titles.some((title) => readPartNumber(title) !== null);
    const started = episodes.find(
      (e) =>
        e.seasonNumber > 0 &&
        startedTogether(e.airDate, startDate) &&
        (e.episodeNumber === 1 || (isPart && startsPart(e, episodes)))
    );
    if (!started || !sharesTitleFamily(titles, general)) continue;
    const { seasonNumber: season, episodeNumber } = started;
    const startsAt = episodeNumber > 1 ? { startsAt: episodeNumber } : {};
    found.push(...titles.map((title) => ({ title, season, ...startsAt })));
  }
  return { found, own };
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

function pickRootFolder(
  input: FolderChoiceInput,
  serviceName: string
): { rootFolderPath: string; animeFolder: { path: string } | undefined } {
  const isAnime = (text: string) => /anime/i.test(text);
  const animeFolder =
    input.anime && input.source === 'radarr' ? input.folders.find((f) => isAnime(f.path)) : undefined;
  const wanted = input.defaults?.rootFolderPath
    ? input.folders.find((f) => samePath(f.path, input.defaults!.rootFolderPath))
    : undefined;
  const rootFolderPath = (animeFolder ?? wanted)?.path;
  if (!rootFolderPath) {
    if (input.folders.length === 0) throw new Error(`No media folder is set in ${serviceName}`);
    throw new Error(
      input.defaults?.rootFolderPath
        ? `The default folder "${input.defaults.rootFolderPath}" was not found in ${serviceName}`
        : `Choose a default folder for ${serviceName} in Seerr`
    );
  }
  return { rootFolderPath, animeFolder };
}

function pickQualityProfile(
  input: FolderChoiceInput,
  animeFolder: { path: string } | undefined,
  serviceName: string
): number {
  const isAnime = (text: string) => /anime/i.test(text);
  const neighbour = animeFolder && input.titles.find((t) => t.path?.startsWith(animeFolder.path));
  const animeProfile = animeFolder && input.profiles.find((p) => isAnime(p.name));
  const defaultProfile = input.defaults?.qualityProfileId
    ? input.profiles.find((p) => p.id === input.defaults!.qualityProfileId)
    : undefined;
  const qualityProfileId = neighbour?.qualityProfileId ?? (animeProfile ?? defaultProfile)?.id;
  if (!qualityProfileId) {
    if (input.profiles.length === 0) throw new Error(`No quality profile is set in ${serviceName}`);
    throw new Error(
      input.defaults?.qualityProfileId
        ? `The default quality profile (${input.defaults.qualityProfileId}) was not found in ${serviceName}`
        : `Choose a default quality profile for ${serviceName} in Seerr`
    );
  }
  return qualityProfileId;
}

export async function enrichMovieAnimeNames(
  names: (string | undefined)[],
  search: string
): Promise<{ romanized: string[]; own: AnimeName[] }> {
  const romanized: string[] = [];
  const own: AnimeName[] = [];
  for (const entry of await findAnimeNames(search).catch(() => [])) {
    if (!sharesTitle(entry.titles, names)) continue;
    names.push(...entry.titles);
    romanized.push(entry.titles[0]);
    own.push(entry);
  }
  return { romanized, own };
}

export function selectSeriesSpecials(
  info: TitleInfo,
  numbers: number[],
  entries: AnimeName[],
  detail: { episodes: { season: number; number: number; airDate?: string; title: string }[] } | null
): Special[] {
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
      'Sonarr has another special at this number. Press Use Sonarr Seasons on the System page.';
    return [];
  });
  if (specials.length === 0) throw new Error(refusal);
  return specials;
}

export async function lookupSeriesToAdd(
  request: ArrRequester,
  seerr: SeerrClient,
  target: DownloadTarget
): Promise<{ existingId: number } | { lookup: ArrRecord }> {
  const tvdbId = await seerr.getTvdbId(target.tmdbId).catch(() => null);
  if (tvdbId) {
    const known = (await request<ArrRecord[]>('sonarr', 'series')).find((s) => s.tvdbId === tvdbId);
    if (known) return { existingId: known.id };
    const [lookup] = await request<ArrRecord[]>('sonarr', `series/lookup?term=tvdb:${tvdbId}`);
    if (!lookup) throw new Error('Sonarr could not find this series');
    return { lookup };
  }
  const matches = await request<ArrRecord[]>('sonarr', `series/lookup?term=tmdb:${target.tmdbId}`);
  const lookup =
    matches.find((m) => m.tmdbId === target.tmdbId) ??
    (matches.length === 1 && !matches[0].tmdbId ? matches[0] : undefined);
  if (!lookup) throw new Error('This series is not on TVDB, so Sonarr cannot add it');
  if (lookup.tvdbId) {
    const known = (await request<ArrRecord[]>('sonarr', 'series')).find(
      (s) => s.tvdbId === lookup.tvdbId
    );
    if (known) return { existingId: known.id };
  }
  return { lookup };
}

/**
 * Without Seerr, new titles go where most of the others are. Seerr knows one movie folder, so
 * anime movies go to the folder with "anime" in its name, if any.
 */
export function resolveFolderChoice(
  input: FolderChoiceInput
): { rootFolderPath: string; qualityProfileId: number } {
  const serviceName = input.source === 'sonarr' ? 'Sonarr' : 'Radarr';
  if (input.ownFolder) {
    const own = input.folders.find((f) => samePath(f.path, input.ownFolder));
    if (!own) throw new Error(`The folder "${input.ownFolder}" was not found in ${serviceName}`);
    if (input.profiles.length > 0) return guessFolder([own], input.profiles, input.titles, input.anime);
  }
  if (!input.seerrIsOn && input.folders.length > 0 && input.profiles.length > 0) {
    return guessFolder(input.folders, input.profiles, input.titles, input.anime);
  }
  const { rootFolderPath, animeFolder } = pickRootFolder(input, serviceName);
  const qualityProfileId = pickQualityProfile(input, animeFolder, serviceName);
  return { rootFolderPath, qualityProfileId };
}
