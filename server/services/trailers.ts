import { normalizeTitle } from './anilistMatcher.js';
import { startedTogether } from './downloads/titleNames.js';
import type { SeerrClient } from './seerrClient.js';

export interface RelatedVideo {
  site?: string;
  key?: string;
  name?: string;
  type?: string;
}

export interface TrailerDto {
  /** The id of the video on YouTube. */
  key: string;
  name: string;
  /** Missing when it is for the whole series, or not certain. */
  season?: number;
}

/** From the first to the last day of a season. */
export interface SeasonDays {
  number: number;
  start: string;
  end: string;
}

/** One anime on AniList, where every season is its own. */
export interface AnimeEntry {
  idMal: number | null;
  format: string | null;
  title: { romaji: string | null; english: string | null; native: string | null };
  startDate: { year: number | null; month: number | null; day: number | null };
  trailer: { id: string | null; site: string | null } | null;
}

/** What is needed to tell which entries belong to a title. */
export interface TrailerTitle {
  mediaType: 'movie' | 'tv';
  names: string[];
  /** The first day of every season, or of the movie. */
  startDates: string[];
}

const MAX_TRAILERS = 24;
const YOUTUBE_KEY = /^[\w-]{11}$/;
const CACHE_TTL_MS = 6 * 60 * 60_000;
const MAX_CACHE_ENTRIES = 200;
const DAY_MS = 86_400_000;
/** Dates differ by time zones and early showings. */
const SAME_DAY_TOLERANCE_MS = 4 * DAY_MS;
/** Longer before a later season, a video may as well be about the one before. */
const AHEAD_MS = 240 * DAY_MS;
const LATER_SEASON =
  /^(?:the )?(?:final|last|season|part|cour|\d+(?:st|nd|rd|th)?|i{2,3}|iv|v)(?: |$)/;

const ENTRY_FIELDS = `idMal format title { romaji english native }
  startDate { year month day } trailer { id site }`;
const ANILIST_QUERY = `query ($search: String) {
  Page(perPage: 25) {
    media(search: $search, type: ANIME) {
      ${ENTRY_FIELDS}
      relations { edges { relationType(version: 2) node { type ${ENTRY_FIELDS} } } }
    }
  }
}`;

/** Real trailers before teasers, and dubs after the original language. */
export function sortVideos(videos: RelatedVideo[]): RelatedVideo[] {
  const rank = ({ name = '', type }: RelatedVideo) =>
    (type === 'Trailer' ? 0 : 2) + (/\bdub(?:bed)?\b/i.test(name) ? 1 : 0);
  return videos
    .filter((v) => v.site === 'YouTube' && (v.type === 'Trailer' || v.type === 'Teaser'))
    .sort((a, b) => rank(a) - rank(b));
}

function startOf({ startDate: { year, month, day } }: AnimeEntry): string {
  if (!year || !month || !day) return '';
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function namesOf({ title }: AnimeEntry): string[] {
  return [title.romaji, title.english, title.native].flatMap((n) => (n ? [normalizeTitle(n)] : []));
}

/** The entries that belong to a title, in the order they came out. */
export function pickEntries(entries: AnimeEntry[], title: TrailerTitle): AnimeEntry[] {
  const known = title.names.map(normalizeTitle);
  let found: AnimeEntry[];
  if (title.mediaType === 'movie') {
    found = entries.filter(
      (e) =>
        e.format !== 'TV' &&
        title.startDates.some((day) => startedTogether(day, startOf(e))) &&
        namesOf(e).some((n) => known.some((k) => n.includes(k) || k.includes(n)))
    );
  } else {
    const series = entries.filter((e) => ['TV', 'TV_SHORT', 'ONA'].includes(e.format ?? ''));
    found = title.startDates.flatMap((day) => {
      const sameDay = series.filter((e) => startedTogether(day, startOf(e)));
      // Short extras often start in the same week as their season
      const main = sameDay.filter((e) => e.format === 'TV');
      return main.length > 0 ? main : sameDay;
    });
    // Later halves of a season, and seasons that are not out yet
    const names = found.flatMap(namesOf);
    found.push(
      ...series.filter((e) =>
        namesOf(e).some((n) =>
          names.some((k) => n.startsWith(`${k} `) && LATER_SEASON.test(n.slice(k.length + 1)))
        )
      )
    );
  }
  const day = (e: AnimeEntry) => startOf(e) || `${e.startDate.year ?? 9999}-99`;
  return [...new Set(found)].sort((a, b) => day(a).localeCompare(day(b)));
}

async function findEntries(search: string): Promise<AnimeEntry[]> {
  type Media = AnimeEntry & {
    relations: { edges: { relationType: string; node: AnimeEntry & { type: string } }[] };
  };
  const res = await fetch('https://graphql.anilist.co', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query: ANILIST_QUERY, variables: { search } }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`AniList error (${res.status})`);
  const json = (await res.json()) as { data?: { Page?: { media?: Media[] } } };
  // The same anime can be found more than once
  const found = new Map<string, AnimeEntry>();
  for (const { relations, ...entry } of json.data?.Page?.media ?? []) {
    const near = relations.edges
      .filter((e) => e.node.type === 'ANIME' && /^(?:PRE|SE)QUEL$/.test(e.relationType))
      .map((e) => e.node);
    for (const e of [entry, ...near]) found.set(`${namesOf(e)[0]} ${startOf(e)}`, e);
  }
  return [...found.values()];
}

/** Kitsu often has another trailer than AniList. */
async function findOnKitsu(idMal: number): Promise<string | undefined> {
  const res = await fetch(
    `https://kitsu.io/api/edge/mappings?filter[externalSite]=myanimelist/anime&filter[externalId]=${idMal}&include=item`,
    { headers: { Accept: 'application/vnd.api+json' }, signal: AbortSignal.timeout(6000) }
  );
  if (!res.ok) throw new Error(`Kitsu error (${res.status})`);
  const json = (await res.json()) as {
    included?: { attributes?: { youtubeVideoId?: string | null } }[];
  };
  return json.included?.[0]?.attributes?.youtubeVideoId ?? undefined;
}

/**
 * The real name of a video, or null when YouTube does not play it here: removed, blocked in this
 * country, or only allowed on YouTube itself. Whatever cannot be checked stays.
 */
export async function checkVideo(key: string, name: string): Promise<TrailerDto | null> {
  const url = encodeURIComponent(`https://www.youtube.com/watch?v=${key}`);
  const signal = AbortSignal.timeout(6000);
  const [info, page] = await Promise.all([
    fetch(`https://www.youtube.com/oembed?format=json&url=${url}`, { signal })
      .then(async (res) =>
        res.ok
          ? ((await res.json()) as { title?: string })
          : { isGone: [400, 401, 403, 404].includes(res.status) }
      )
      .catch(() => ({})),
    // YouTube refuses every video without a page around it, and any page will do
    fetch(`https://www.youtube.com/embed/${key}`, {
      headers: { Referer: 'https://example.com/' },
      signal,
    })
      .then((res) => res.text())
      .catch(() => ''),
  ]);
  const status = /previewPlayabilityStatus\\?":\{\\?"status\\?":\\?"(\w+)/.exec(page)?.[1];
  if (('isGone' in info && info.isGone) || status === 'UNPLAYABLE' || status === 'ERROR') {
    return null;
  }
  return { key, name: ('title' in info && info.title?.trim()) || name };
}

export function listSeasonDays(
  episodes: { season: number; airDate: string }[]
): SeasonDays[] {
  const days = new Map<number, string[]>();
  for (const { season, airDate } of episodes) {
    if (season > 0 && airDate) days.set(season, [...(days.get(season) ?? []), airDate.slice(0, 10)]);
  }
  return [...days]
    .map(([number, all]) => ({ number, all: all.sort() }))
    .map(({ number, all }) => ({ number, start: all[0], end: all.at(-1)! }))
    .sort((a, b) => a.number - b.number);
}

/** The season a name says, like "Season 2", "2nd Season" or "第2期". */
export function readNamedSeason(name: string, seasons: SeasonDays[]): number | undefined {
  const text = name.normalize('NFKC');
  const last = seasons.at(-1)?.number ?? 1;
  const match =
    /\bseason\s*(\d{1,2})\b|\b(\d{1,2})(?:st|nd|rd|th)\s+season\b|(\d{1,2})\s*期|\bS(\d{1,2})\b/i.exec(
      text
    );
  const number = Number(match?.slice(1).find(Boolean));
  // One more than are known, since a new season gets a trailer before it gets a date
  if (number >= 1 && number <= last + 1) return number;
  return /\bfinal season\b/i.test(text) && last > 1 ? last : undefined;
}

/** The season that was running on a day. */
export function seasonOn(day: string, seasons: SeasonDays[]): number | undefined {
  const at = Date.parse(day);
  return seasons.find(
    ({ start, end }) =>
      at >= Date.parse(start) - SAME_DAY_TOLERANCE_MS &&
      at <= Date.parse(end) + SAME_DAY_TOLERANCE_MS
  )?.number;
}

/** The season a video was made for, when it came out before or during it. */
export function seasonOfUpload(day: string, seasons: SeasonDays[]): number | undefined {
  const at = Date.parse(day);
  if (Number.isNaN(at)) return undefined;
  const next = seasons.find(({ start }) => Date.parse(start) > at);
  const isFirst = next === seasons[0];
  const isAhead = next && (isFirst || Date.parse(next.start) - at <= AHEAD_MS);
  return seasonOn(day, seasons) ?? (isAhead ? next.number : undefined);
}

/** The day a video came out, or undefined when YouTube does not tell. */
async function findUploadDay(key: string): Promise<string | undefined> {
  const page = await fetch(`https://www.youtube.com/watch?v=${key}`, {
    signal: AbortSignal.timeout(5000),
  })
    .then((res) => res.text())
    .catch(() => '');
  return /"(?:publishDate|uploadDate)":"(\d{4}-\d{2}-\d{2})/.exec(page)?.[1];
}

/** Every trailer of a title that plays here. Seerr only knows those of the whole series. */
export class TrailerFinder {
  private readonly cache = new Map<string, { at: number; trailers: Promise<TrailerDto[]> }>();

  constructor(private readonly seerr: Pick<SeerrClient, 'getMediaDetail' | 'getVideos'>) {}

  list(mediaType: 'movie' | 'tv', tmdbId: number): Promise<TrailerDto[]> {
    const id = `${mediaType}:${tmdbId}`;
    const cached = this.cache.get(id);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.trailers;
    this.cache.delete(id);
    const forget = () => this.cache.delete(id);
    const trailers = this.find(mediaType, tmdbId, forget);
    this.cache.set(id, { at: Date.now(), trailers });
    trailers.catch(forget);
    if (this.cache.size > MAX_CACHE_ENTRIES) {
      this.cache.delete(this.cache.keys().next().value as string);
    }
    return trailers;
  }

  /** `onMissing` is called when a source did not answer, so the next visit asks again. */
  private async find(
    mediaType: 'movie' | 'tv',
    tmdbId: number,
    onMissing: () => void
  ): Promise<TrailerDto[]> {
    const skip = () => {
      onMissing();
      return undefined;
    };
    const [detail, main] = await Promise.all([
      this.seerr.getMediaDetail(mediaType, tmdbId),
      this.seerr.getVideos(mediaType, tmdbId),
    ]);
    if (!detail) return [];
    const seasonDays = listSeasonDays(detail.episodes);

    const ownLanguage = async () =>
      main.language && main.language !== 'en'
        ? ((await this.seerr.getVideos(mediaType, tmdbId, main.language).catch(skip))?.videos ?? [])
        : [];
    const anime = async () => {
      if (detail.category !== 'anime') return [];
      const starts = detail.episodes.filter((e) => e.number === 1 && e.season > 0);
      const entries = pickEntries((await findEntries(main.originalTitle).catch(skip)) ?? [], {
        mediaType,
        names: [detail.title, main.originalTitle],
        startDates: [detail.releaseDate, ...starts.map((e) => e.airDate)].filter(Boolean),
      });
      return Promise.all(
        entries.map(async (entry) => ({
          season: seasonOn(startOf(entry), seasonDays),
          keys: [
            entry.trailer?.site === 'youtube' ? entry.trailer.id : undefined,
            entry.idMal ? await findOnKitsu(entry.idMal).catch(skip) : undefined,
          ],
        }))
      );
    };

    const [own, seasons] = await Promise.all([ownLanguage(), anime()]);
    const names = new Map<string, string>();
    const add = (key: string | null | undefined, name?: string) => {
      const id = key?.trim() ?? '';
      if (YOUTUBE_KEY.test(id) && !names.has(id)) names.set(id, name?.trim() || 'Trailer');
    };
    for (const list of [main.videos, own]) {
      for (const { key, name } of sortVideos(list)) add(key, name);
    }
    const seasonOfEntry = new Map<string, number>();
    for (const { season, keys } of seasons) {
      for (const key of keys) {
        add(key);
        if (key && season && !seasonOfEntry.has(key)) seasonOfEntry.set(key, season);
      }
    }
    const findSeason = async ({ key, name }: TrailerDto): Promise<number | undefined> => {
      if (seasonDays.length === 0) return undefined;
      const known = readNamedSeason(name, seasonDays) ?? seasonOfEntry.get(key);
      if (known !== undefined || seasonDays.length === 1) return known ?? seasonDays[0].number;
      const day = await findUploadDay(key);
      return day ? seasonOfUpload(day, seasonDays) : undefined;
    };

    const checked = await Promise.all(
      [...names].slice(0, MAX_TRAILERS).map(async ([key, name]) => {
        const trailer = await checkVideo(key, name);
        const season = trailer ? await findSeason(trailer) : undefined;
        return trailer && { ...trailer, ...(season ? { season } : {}) };
      })
    );
    // The whole series first, then season by season
    return checked
      .filter((t) => t !== null)
      .sort((a, b) => (a.season ?? 0) - (b.season ?? 0));
  }
}
