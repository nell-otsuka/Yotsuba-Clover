import type { SavedAniListMatch } from '../types.js';
import { daysApart, namesSeason, normalizeTitle, SAME_START_DAYS } from './anilistMatcher.js';
import { partKey } from './anilistParts.js';
import type { AniListStatus } from './anilistProgress.js';

/**
 * Finds the entries of a user's own AniList list that belong to a title in the library.
 *
 * Every season is its own entry on AniList, and a long season can be several. Names differ too much
 * to tell them apart, but an entry starts on the day its first episode aired. So an entry belongs
 * to a season when both are the same series and both start on the same day.
 */

/** One entry of the user's list, with what is needed to recognize it. */
export interface ListEntry {
  id: number;
  status: AniListStatus;
  progress: number;
  /** When it was finished or last changed (ISO time). */
  seenAt: string;
  /** When it was first found paused or dropped (ISO time). */
  shelvedAt?: string;
  title: string;
  cover: string | null;
  /** Every known name, normalized. */
  names: string[];
  format: string | null;
  episodes: number | null;
  year: number | null;
  /** The day it started, as `2021-01-08`. */
  startDate?: string;
  /** Entries that come right before or after it. */
  neighbours: number[];
}

export interface LibraryEpisode {
  itemId: string;
  season: number;
  number: number;
  /** Last episode in a file that holds several. */
  lastNumber: number;
  airDate?: string;
}

export interface LibraryTitle {
  /** Library id of the movie or series (`jf-<id>`). */
  id: string;
  /** `tmdb-tv-<id>`, or the library id when that is not known. */
  key: string;
  name: string;
  originalTitle?: string;
  year?: number;
  airDate?: string;
  isMovie: boolean;
  /** The AniList entries that belong to it according to the public list of anime ids. */
  listedIds?: number[];
  /** Whether every episode is in the list, installed or not. */
  isWhole?: boolean;
  /** A movie is its own only episode. Specials are left out. */
  episodes: LibraryEpisode[];
}

/** The stretch of a season that one entry covers. */
export interface MatchedPart {
  season: number;
  /** Below 1 when the entry began in a season before. */
  startsAt: number;
  /** Null when the user chose not to sync it. */
  mediaId: number | null;
  /** Missing when the entry is not on the list. */
  entry?: ListEntry;
  /** The entry whose card has these episodes, with the first and the last of them. */
  card?: number;
  from?: number;
  to?: number;
}

export interface TitleMatch {
  parts: MatchedPart[];
  /** Seasons that probably are on the list, where only the user can tell. */
  unsure: number[];
  /** Sure matches that were not saved yet, by the key they are saved under. */
  found: Record<string, SavedAniListMatch>;
}

/** How alike two names must be when both came out on the same day. */
const SAME_NAME_WORDS = 0.6;
const SEASON_FORMATS = new Set(['TV', 'ONA']);

function sharedWords(a: string, b: string): number {
  const left = new Set(a.split(' '));
  const right = new Set(b.split(' '));
  const shared = [...left].filter((word) => right.has(word)).length;
  return shared / Math.max(left.size, right.size);
}

export class AniListIndex {
  private readonly byId: Map<number, ListEntry>;
  private readonly byName = new Map<string, ListEntry[]>();

  constructor(readonly entries: ListEntry[]) {
    this.byId = new Map(entries.map((entry) => [entry.id, entry]));
    for (const entry of entries) {
      for (const name of new Set(entry.names)) {
        const same = this.byName.get(name);
        if (same) same.push(entry);
        else this.byName.set(name, [entry]);
      }
    }
  }

  get(id: number): ListEntry | undefined {
    return this.byId.get(id);
  }

  named(names: string[]): ListEntry[] {
    return [...new Set(names.flatMap((name) => this.byName.get(name) ?? []))];
  }

  /** The given entries and all that follow or precede them, as far as the list knows. */
  chain(from: ListEntry[]): Set<ListEntry> {
    const found = new Set(from);
    for (const entry of found) {
      for (const id of entry.neighbours) {
        const next = this.byId.get(id);
        if (next) found.add(next);
      }
    }
    return found;
  }
}

function matchMovie(title: LibraryTitle, names: string[], list: AniListIndex) {
  const movies = list.entries.filter((entry) => entry.format === 'MOVIE');
  const listed = movies.filter((entry) => title.listedIds?.includes(entry.id));
  if (listed.length === 1) return { entry: listed[0], unsure: false };
  const sameName = list.named(names).filter((entry) => entry.format === 'MOVIE');
  const sameYear = sameName.filter((entry) => title.year && entry.year === title.year);
  if (sameYear.length === 1) return { entry: sameYear[0], unsure: false };
  const sameDay = movies.filter(
    (entry) =>
      daysApart(entry.startDate, title.airDate) <= SAME_START_DAYS &&
      names.some((a) => entry.names.some((b) => sharedWords(a, b) >= SAME_NAME_WORDS))
  );
  if (sameDay.length === 1) return { entry: sameDay[0], unsure: false };
  return { entry: undefined, unsure: sameName.length + sameDay.length > 0 };
}

interface SeasonMatch {
  parts: { startsAt: number; entry: ListEntry }[];
  unsure: boolean;
}

interface SeasonLookupContext {
  season: number;
  names: string[];
  list: AniListIndex;
  sameName: ListEntry[];
  chain: Set<ListEntry>;
  isFree: (entry: ListEntry) => boolean;
}

/** Same series, and started on the day this episode aired. */
function findEntriesStartingWith(
  episode: LibraryEpisode,
  ctx: SeasonLookupContext
): ListEntry[] {
  const found = ctx.list.entries.filter((entry) => {
    const days = daysApart(entry.startDate, episode.airDate);
    if (days > SAME_START_DAYS || !ctx.isFree(entry)) return false;
    if (ctx.chain.has(entry)) return SEASON_FORMATS.has(entry.format || '');
    // Small extras often carry the name of the series and start in the same week
    return (
      entry.format === 'TV' &&
      days <= 1 &&
      entry.names.some((known) =>
        ctx.names.some(
          (name) => known.startsWith(`${name} `) || sharedWords(known, name) >= SAME_NAME_WORDS
        )
      )
    );
  });
  const nearest = Math.min(...found.map((e) => daysApart(e.startDate, episode.airDate)));
  return found.filter((e) => daysApart(e.startDate, episode.airDate) === nearest);
}

/** The number the season begins with, which is not known when its first episode is missing. */
function findSeasonStartNumber(
  title: LibraryTitle,
  season: number,
  first: LibraryEpisode,
  entry: ListEntry
): number | undefined {
  if (season === 1 || first.number === 1) return 1;
  const before = title.episodes.filter((ep) => ep.season === season - 1).at(-1);
  if (before?.lastNumber === first.number - 1) return first.number;
  return entry.episodes && entry.episodes < first.number ? first.number : undefined;
}

/** Without the first episode there is no day to compare, but the name and year can be enough. */
function findFallbackByYear(
  ctx: SeasonLookupContext,
  seasonYear: number
): ListEntry | undefined {
  const pool = ctx.season === 1 ? ctx.sameName : [...ctx.chain];
  const sameYear = pool.filter(
    (entry) =>
      ctx.isFree(entry) &&
      entry.year === seasonYear &&
      (ctx.season === 1
        ? entry.format !== 'MUSIC'
        : SEASON_FORMATS.has(entry.format || '') &&
          entry.names.some((name) => namesSeason(name, ctx.season)))
  );
  return sameYear.length === 1 ? sameYear[0] : undefined;
}

function matchSeason(
  title: LibraryTitle,
  season: number,
  names: string[],
  list: AniListIndex,
  used: Set<number>
): SeasonMatch {
  const episodes = title.episodes.filter((ep) => ep.season === season);
  const first = episodes[0];
  const sameName = list.named(names).filter((entry) => entry.format !== 'MOVIE');
  const listed = list.entries.filter((entry) => title.listedIds?.includes(entry.id));
  const ctx: SeasonLookupContext = {
    season,
    names,
    list,
    sameName,
    chain: list.chain([...sameName, ...listed]),
    isFree: (entry) => !used.has(entry.id),
  };

  const parts: SeasonMatch['parts'] = [];
  const seasonYear = season === 1 ? title.year : Number(first.airDate?.slice(0, 4)) || undefined;
  const candidates = findEntriesStartingWith(first, ctx);
  const picked =
    candidates.length === 1
      ? candidates[0]
      : candidates.length === 0 && seasonYear
        ? findFallbackByYear(ctx, seasonYear)
        : undefined;
  if (picked) {
    const startsAt = findSeasonStartNumber(title, season, first, picked);
    if (startsAt) parts.push({ startsAt, entry: picked });
  }

  // The season goes on in the next entry where the one before it ends
  for (let last = parts.at(-1); last?.entry.episodes; last = parts.at(-1)) {
    const startsAt: number = last.startsAt + last.entry.episodes;
    const episode = episodes.find((ep) => ep.number === startsAt);
    const next = episode
      ? findEntriesStartingWith(episode, ctx).filter((entry) => entry !== last?.entry)
      : [];
    if (next.length !== 1 || parts.some((part) => part.entry === next[0])) break;
    parts.push({ startsAt, entry: next[0] });
  }

  const probable = [...ctx.chain].filter(
    (entry) =>
      ctx.isFree(entry) &&
      entry.status !== 'PLANNING' &&
      SEASON_FORMATS.has(entry.format || '') &&
      seasonYear !== undefined &&
      entry.year !== null &&
      Math.abs(entry.year - seasonYear) <= 1
  );
  return { parts, unsure: parts.length === 0 && probable.length > 0 };
}

/** Long series are one entry on AniList, which goes on through the seasons they have here. */
function continueEntry(
  title: LibraryTitle,
  season: number,
  parts: MatchedPart[]
): MatchedPart | undefined {
  const [previous] = parts
    .filter((part) => part.season === season - 1)
    .sort((a, b) => b.startsAt - a.startsAt);
  if (!title.isWhole || !previous?.entry) return undefined;
  const episodesOf = (n: number) => title.episodes.filter((ep) => ep.season === n);
  const before = episodesOf(season - 1).at(-1)!.lastNumber;
  const own = episodesOf(season);
  const covered = before - previous.startsAt + 1;
  // Without a number of episodes it is still airing, so everything after it belongs to it as well
  if (previous.entry.episodes && previous.entry.episodes < covered + own.length) return undefined;
  const isCountingOn = own[0].number > before;
  return { ...previous, season, startsAt: isCountingOn ? previous.startsAt : 1 - covered };
}

/** Saved choices always count. The rest is filled in where there is no doubt. */
export function matchTitle(
  title: LibraryTitle,
  list: AniListIndex,
  saved: Record<string, SavedAniListMatch>
): TitleMatch {
  const names = [title.name, title.originalTitle]
    .filter((name): name is string => Boolean(name?.trim()))
    .map(normalizeTitle)
    .filter(Boolean);
  const result: TitleMatch = { parts: [], unsure: [], found: {} };
  const seasons = [...new Set(title.episodes.map((ep) => ep.season))].sort((a, b) => a - b);
  const savedParts = new Map(
    seasons.map((season) => {
      const key = `${title.key}:${season}`;
      const firstKey = saved[key] ? key : `${title.id}:${season}`;
      const parts = Object.entries(saved)
        .filter(([k]) => k === firstKey || k.startsWith(`${key}@`))
        .map(([, match]) => ({ mediaId: match.mediaId, startsAt: match.startsAt ?? 1 }));
      return [season, parts] as const;
    })
  );
  const used = new Set([...savedParts.values()].flat().map((part) => part.mediaId ?? 0));

  for (const season of seasons) {
    const known = savedParts.get(season) ?? [];
    for (const { mediaId, startsAt } of known) {
      const entry = mediaId === null ? undefined : list.get(mediaId);
      result.parts.push({ season, startsAt, mediaId, entry });
    }
    if (known.length > 0) continue;

    let match: SeasonMatch;
    if (title.isMovie) {
      const { entry, unsure } = matchMovie(title, names, list);
      match = { parts: entry ? [{ startsAt: 1, entry }] : [], unsure };
    } else {
      match = matchSeason(title, season, names, list, used);
    }
    const continued =
      match.parts.length === 0 ? continueEntry(title, season, result.parts) : undefined;
    if (continued) {
      result.parts.push(continued);
      continue;
    }
    if (match.unsure) result.unsure.push(season);
    match.parts.forEach(({ startsAt, entry }, index) => {
      used.add(entry.id);
      result.parts.push({ season, startsAt, mediaId: entry.id, entry });
      const key = `${title.key}:${season}`;
      result.found[index === 0 ? key : partKey(key, startsAt)] = {
        mediaId: entry.id,
        localTitle: title.name,
        season,
        title: entry.title,
        cover: entry.cover,
        format: entry.format,
        year: entry.year,
        confirmed: false,
        ...(startsAt > 1 ? { startsAt } : {}),
      };
    });
  }
  result.parts.sort((a, b) => a.season - b.season || a.startsAt - b.startsAt);
  return result;
}

/** The part of the title that an episode belongs to. */
export function partOf(parts: MatchedPart[], episode: LibraryEpisode): MatchedPart | undefined {
  return parts
    .filter(
      ({ season, startsAt, from = startsAt, to = Infinity }) =>
        season === episode.season && from <= episode.number && episode.number <= to
    )
    .at(-1);
}

/** Whether the list says that this episode was seen. */
export function isSeen(part: MatchedPart | undefined, episode: LibraryEpisode): boolean {
  if (!part?.entry) return false;
  const { status, progress, episodes } = part.entry;
  const isFinished = status === 'COMPLETED' || status === 'REPEATING';
  const seen = isFinished ? (episodes ?? progress) : progress;
  return episode.lastNumber < part.startsAt + seen;
}
