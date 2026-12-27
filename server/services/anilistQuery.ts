import { mediaTitle } from './anilistClient.js';
import type { SeasonQuery } from './anilistFinder.js';
import { normalizeTitle } from './anilistMatcher.js';
import type { AniListMedia } from './anilistMatcher.js';
import { firstEpisodeOf, isSpecialsKey, partKey } from './anilistParts.js';
import type {
  AniListEdit,
  AniListEntry,
  AniListScoreFormat,
  AniListStatus,
  AniListUpdate,
} from './anilistProgress.js';
import { findSpecialEntry } from './downloads/specials.js';
import type { SavedAniListMatch } from '../types.js';

/** `<library item id>:<season>`, with `@<episode>` for a later part of that season */
export const MATCH_KEY = /^[\w-]{1,100}:\d{1,3}$/;
export const PART_KEY = /^[\w-]{1,100}:\d{1,3}(@\d{1,4})?$/;
/** More specials than any series has. */
const MAX_SPECIALS = 500;
/** More episodes than any season has. */
const MAX_EPISODES = 2000;
/** The highest score of any score system. */
const MAX_SCORE = 100;
const MAX_PROGRESS = 100_000;
const ITEM_ID = /^jf-([\w-]{1,100})$/;

const STATUSES = new Set<unknown>([
  'CURRENT',
  'PLANNING',
  'COMPLETED',
  'DROPPED',
  'PAUSED',
  'REPEATING',
] satisfies AniListStatus[]);

export type MatchState = 'confirmed' | 'auto' | 'unsure' | 'none' | 'ignored';

export interface MatchResponse {
  state: MatchState;
  /** Where the user's choice is saved: for the season, or for the later part that is asked about. */
  partKey: string;
  media?: AniListMedia;
  entry?: AniListEntry | null;
  /** What saving the current episode would change, or null when nothing would. */
  plan?: AniListUpdate | null;
  scoreFormat?: AniListScoreFormat;
  candidates?: AniListMedia[];
}

export interface SpecialDate {
  number: number;
  airDate: string;
  title: string;
}

export interface KeyedMatchQuery extends SeasonQuery {
  key: string;
  legacyKey?: string;
  /** Every special of the series, to tell which of them an entry covers. */
  specials: SpecialDate[];
}

export function readEdit(body: unknown): AniListEdit | null {
  const { status, progress, repeat, score } = (body || {}) as Record<string, unknown>;
  const isCount = (value: unknown): value is number =>
    Number.isInteger(value) && Number(value) >= 0 && Number(value) <= MAX_PROGRESS;
  const isScore = typeof score === 'number' && score >= 0 && score <= MAX_SCORE;
  if (!STATUSES.has(status) || !isCount(progress) || !isCount(repeat) || !isScore) return null;
  return { status: status as AniListStatus, progress, repeat, score };
}

/** The title in the library. Missing when it is not installed. */
export function readItemId(value: unknown): string | undefined {
  return typeof value === 'string' ? ITEM_ID.exec(value)?.[1] : undefined;
}

export function readLegacyKey(key: string, value: unknown): string | undefined {
  return typeof value === 'string' && value !== key && MATCH_KEY.test(value) ? value : undefined;
}

function readSpecials(value: unknown): SpecialDate[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_SPECIALS).flatMap((raw) => {
    const { number, airDate, title } = (raw ?? {}) as Record<string, unknown>;
    return Number.isInteger(number) && typeof airDate === 'string'
      ? [{ number: Number(number), airDate: airDate.slice(0, 10), title: String(title ?? '').slice(0, 200) }]
      : [];
  });
}

function readEpisodes(value: unknown): SeasonQuery['episodes'] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_EPISODES).flatMap((raw) => {
    const { number, airDate } = (raw ?? {}) as Record<string, unknown>;
    return Number.isInteger(number) && typeof airDate === 'string'
      ? [{ number: Number(number), airDate: airDate.slice(0, 10) }]
      : [];
  });
}

function readBefore(value: unknown): SeasonQuery['before'] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_EPISODES).flatMap((raw) => {
    const { airDate, count } = (raw ?? {}) as Record<string, unknown>;
    return typeof airDate === 'string' && Number.isInteger(count) && Number(count) > 0
      ? [{ airDate: airDate.slice(0, 10), count: Number(count) }]
      : [];
  });
}

function readTrimmedTitle(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, 300) : '';
}

function readPositiveYear(value: unknown): number | undefined {
  const year = Number(value);
  return Number.isInteger(year) && year > 1900 ? year : undefined;
}

function readOriginalTitle(value: unknown): string | undefined {
  return typeof value === 'string' ? value.slice(0, 300) : undefined;
}

function readTitleKey(key: string): string | undefined {
  const [, kind, tmdbId] = /^tmdb-(tv|movie)-(\d+):/.exec(key) ?? [];
  return kind ? `${kind}:${tmdbId}` : undefined;
}

export function readMatchQuery(body: unknown): KeyedMatchQuery | null {
  const b = (body || {}) as Record<string, unknown>;
  const key = typeof b.key === 'string' ? b.key : '';
  const title = readTrimmedTitle(b.title);
  const season = Number(b.season);
  if (!MATCH_KEY.test(key) || !title || !Number.isInteger(season) || season < 0) return null;
  return {
    key,
    titleKey: readTitleKey(key),
    legacyKey: readLegacyKey(key, b.legacyKey),
    title,
    originalTitle: readOriginalTitle(b.originalTitle),
    year: readPositiveYear(b.year),
    isMovie: Boolean(b.isMovie),
    season,
    episode: Number(b.episode) || 1,
    firstEpisode: Number(b.firstEpisode) || 1,
    specials: readSpecials(b.specials),
    episodes: readEpisodes(b.episodes),
    before: readBefore(b.before),
  };
}

export function parseMatchPutInput(body: Record<string, unknown>) {
  const query = readMatchQuery(body);
  const { mediaId, partKey: rawKey } = body as { mediaId?: unknown; partKey?: unknown };
  const isSpecial = Boolean(query && isSpecialsKey(query.key));
  const key = isSpecial
    ? partKey(query!.key, query!.episode)
    : typeof rawKey === 'string' && PART_KEY.test(rawKey)
      ? rawKey
      : query?.key;
  const isPart = key !== query?.key && Boolean(key?.startsWith(`${query?.key}@`));
  const validMediaId = mediaId === null || (Number.isInteger(mediaId) && Number(mediaId) > 0);
  if (!query || !key || !validMediaId) return null;
  return { query, key, isPart, isSpecial, mediaId: mediaId as number | null };
}

/** The library number that would be episode 1 of the entry, so a special keeps its place in it. */
function startOfSpecial(media: AniListMedia, { specials, episode }: KeyedMatchQuery): number {
  const found = findSpecialEntry([media], specials, episode);
  return episode - (found?.position ?? 1) + 1;
}

/** Which entry a special belongs to, by the days they aired. Sure when the name fits as well. */
export function pickSpecial(query: KeyedMatchQuery, candidates: AniListMedia[]) {
  const found = findSpecialEntry(candidates, query.specials, query.episode);
  if (!found) return { media: null, sure: false };
  const { title, synonyms } = found.entry;
  const known = [title.romaji, title.english, title.native, ...(synonyms ?? [])]
    .filter((name): name is string => Boolean(name))
    .map(normalizeTitle);
  const wanted = [query.title, query.originalTitle ?? ''].map(normalizeTitle).filter(Boolean);
  return {
    media: found.entry,
    sure: known.some((name) => wanted.some((w) => name.startsWith(w))),
  };
}

/** The library episode an entry begins with. */
export function startOf(media: AniListMedia, query: KeyedMatchQuery): number {
  return isSpecialsKey(query.key)
    ? startOfSpecial(media, query)
    : firstEpisodeOf(media, query.firstEpisode);
}

export function savedFrom(
  media: AniListMedia,
  query: KeyedMatchQuery,
  confirmed: boolean,
  startsAt: number
): SavedAniListMatch {
  return {
    mediaId: media.id,
    localTitle: query.title,
    season: query.season,
    title: mediaTitle(media),
    cover: media.cover,
    format: media.format,
    year: media.year,
    confirmed,
    ...(startsAt === 1 ? {} : { startsAt }),
  };
}
