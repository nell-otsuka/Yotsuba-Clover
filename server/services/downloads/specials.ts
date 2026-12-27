import type { ArrEpisode, ParsedRelease, TitleInfo } from './arrTitles.js';
import type { QbitFileDto } from '../qbitClient.js';
import {
  findKnownTitles,
  normalizeTitle,
  readEpisodeRange,
  readSeasonRange,
  stripKnownTitles,
} from './releaseName.js';
import type { AnimeName } from './titleNames.js';

/**
 * Specials and OVAs are numbered differently everywhere, so a number alone says little. A release
 * or file only counts as a special when it says so by its Sonarr number or by its own name.
 */

const DAY_MS = 86_400_000;
/** Dates differ by time zones and early showings. */
const SAME_DAY_TOLERANCE_MS = 3 * DAY_MS;
const MIN_OWN_NAME = 4;
const MIN_SUBTITLE = 8;

/** Openings, menus, trailers and other things that are no episode. */
export const NO_EPISODE =
  /\b(?:nc(?:op|ed)\d*|creditless|clean (?:op|ed|opening|ending)|menus?|pv\d*|cm\d*|trailers?|teasers?|previews?|promos?|samples?|sub(?:title)? files?|ost|soundtracks?|manga|artbooks?|light novels?|scans?|lyrics|interviews?)\b/i;
const GENERIC_WORDS =
  /\b(?:ovas?|oads?|oavs?|onas?|specials?|sps?|extras?|bonus|episodes?|eps?|parts?|volumes?|vols?|chapters?|season|no|the|a|and|\d+(?:st|nd|rd|th)?|i{1,3}|iv|v)\b/gi;
const SPECIAL_WORD = /\b(?:ova|oad|oav|specials?|sp)s?(?:[ ._#-]*(\d{1,2}))?\b/i;
const TITLE_ENDS = /\b(?:ova|oad|oav|specials?|sp\d*|s00)(?=s?\b|e\d)/gi;
const PACK_WORDS =
  /\b(?:batch|complete|collection|ovas|oads|specials|s\d{1,2}(?!\d*e\d)|seasons?[ ._]*\d)\b|\+/i;

export interface Special {
  episode: ArrEpisode;
  /** Names that stand for this special, or for a few that belong together. */
  names: SpecialName[];
  /** The number a generic title gives it: 2 for "OVA 2". */
  genericNumber?: number;
  /** Nothing else can be meant by "OVA" or "Special". */
  isOnly: boolean;
}

export interface SpecialName {
  title: string;
  /** Which one of those that share the name, or null when it has the name for itself. */
  part: number | null;
}

interface EntryDates {
  format: string | null;
  episodes: number | null;
  startDate?: string;
  endDate?: string;
}

export interface SpecialEntry<T> {
  entry: T;
  /** The episode of the entry that this special is. */
  position: number;
}

const clean = (text: string) => text.replace(/[_.]/g, ' ');

interface SpecialDay {
  number: number;
  airDate?: string;
  title?: string;
}

/** All of them, and those that share a name: "Lost Letters (1)" and "Lost Letters (2)". */
function listGroups(specials: SpecialDay[]): SpecialDay[][] {
  const groups = new Map<string, SpecialDay[]>();
  for (const special of specials) {
    const { title } = splitPart(special.title ?? '');
    for (const name of new Set([title, title.split(':')[0]])) {
      const key = normalizeTitle(name);
      if (key) groups.set(key, [...(groups.get(key) ?? []), special]);
    }
  }
  return [specials, ...[...groups.values()].filter((group) => group.length > 1)];
}

/**
 * The entry on AniList that a special belongs to. Only when the days of the entry cover exactly as
 * many specials as it has episodes, or of those that share a name, so nothing is ever guessed.
 */
export function findSpecialEntry<T extends EntryDates>(
  entries: T[],
  specials: SpecialDay[],
  number: number
): SpecialEntry<T> | null {
  const time = (day?: string) => Date.parse(day?.slice(0, 10) ?? '');
  const groups = listGroups(specials);
  const found = entries.flatMap((entry) => {
    const start = time(entry.startDate);
    const end = entry.episodes === 1 ? start : time(entry.endDate);
    if (!entry.episodes || ['TV', 'TV_SHORT', 'MUSIC'].includes(entry.format ?? '')) return [];
    if (Number.isNaN(start) || Number.isNaN(end)) return [];
    const isNear = (special: SpecialDay | undefined, day: number) =>
      Math.abs(time(special?.airDate) - day) <= SAME_DAY_TOLERANCE_MS;
    for (const group of groups) {
      const covered = group
        .filter(({ airDate }) => {
          const day = time(airDate);
          return day >= start - SAME_DAY_TOLERANCE_MS && day <= end + SAME_DAY_TOLERANCE_MS;
        })
        .sort((a, b) => time(a.airDate) - time(b.airDate) || a.number - b.number);
      const at = covered.findIndex((s) => s.number === number);
      const fits =
        covered.length === entry.episodes &&
        isNear(covered[0], start) &&
        isNear(covered.at(-1), end);
      if (at !== -1 && fits) return [{ entry, position: at + 1 }];
    }
    return [];
  });
  return found.length === 1 ? found[0] : null;
}

/** What is left of a name without the series and words like "OVA 2". */
function ownPart(title: string, info: Pick<TitleInfo, 'names'>): string {
  return normalizeTitle(stripKnownTitles(clean(title), info.names).replace(GENERIC_WORDS, ' '));
}

/** "Lost Letters (2)" and "Lost Letters Part 2" are the second of "Lost Letters". */
function splitPart(title: string): SpecialName {
  const match =
    /^(.*?)[\s,:-]*(?:\((\d{1,2})\)|\b(?:part|pt|episode|ep|vol(?:ume)?|chapter)\.?\s*(\d{1,2})|#(\d{1,2})|\s(\d{1,3}))\s*$/i.exec(
      title
    );
  const number = match?.[2] ?? match?.[3] ?? match?.[4] ?? match?.[5];
  return match?.[1].trim() && number
    ? { title: match[1].trim(), part: Number(number) }
    : { title, part: null };
}

/** "Lost Letters II: The Harbour (1)" is "Lost Letters", or nothing when it has no own name. */
export function shortName(title: string, info: Pick<TitleInfo, 'names'>): string | undefined {
  const name = splitPart(title)
    .title.split(':')[0]
    .replace(/[\s-]+(?:part\s+)?(?:\d{1,2}|i{1,3}|iv|v)$/i, '')
    .trim();
  return ownPart(name, info).length >= MIN_OWN_NAME ? name : undefined;
}

export function describeSpecial(
  info: Pick<TitleInfo, 'names' | 'episodes'>,
  number: number,
  entries: AnimeName[]
): Special | null {
  const specials = info.episodes.filter((e) => e.seasonNumber === 0);
  const episode = specials.find((e) => e.episodeNumber === number);
  if (!episode) return null;

  const names: SpecialName[] = [];
  const add = (name: SpecialName) => {
    const key = normalizeTitle(name.title);
    if (ownPart(name.title, info).length < MIN_OWN_NAME) return;
    if (!names.some((n) => normalizeTitle(n.title) === key)) names.push(name);
  };
  if (episode.title) {
    // "Lamp Diaries 7 (Powder)" is mostly just called "Lamp Diaries 07"
    const own = splitPart(episode.title.replace(/(\s\d{1,3})\s*\([^()]*\D[^()]*\)\s*$/, '$1'));
    const key = normalizeTitle(own.title);
    const shared = specials.filter((e) => normalizeTitle(splitPart(e.title ?? '').title) === key);
    add({ title: episode.title, part: null });
    if (shared.length > 1 && own.part !== null) add(own);
    // "Series the Movie Part 3: The Last Lamp" is also called "Last Lamp"
    const subtitle = /:\s*(?:the |an? )?([^:]+)$/i.exec(episode.title)?.[1] ?? '';
    if (normalizeTitle(subtitle).length >= MIN_SUBTITLE) add({ title: subtitle, part: null });
  }
  const match = findSpecialEntry(
    entries,
    specials.map((e) => ({ number: e.episodeNumber, airDate: e.airDate, title: e.title })),
    number
  );
  for (const title of match?.entry.titles ?? []) {
    add({ title, part: match!.entry.episodes === 1 ? null : match!.position });
  }

  const generic = SPECIAL_WORD.exec(episode.title ?? '');
  const isGeneric = Boolean(generic) && ownPart(episode.title ?? '', info) === '';
  return {
    episode,
    names,
    ...(isGeneric && generic![1] ? { genericNumber: Number(generic![1]) } : {}),
    isOnly: specials.length === 1,
  };
}

/** The numbers of an episode in a name, without years, sizes and what is in brackets. */
function readPart(name: string): number | null {
  const text = clean(name)
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\((?!\d{1,2}\))[^)]*\)/g, ' ')
    .replace(/\b\d{3,4}[pi]\b.*$/i, ' ');
  const match =
    /(?:\b(?:part|pt|episode|ep|vol(?:ume)?|ova|oad|special|sp)[ .#-]*|\bE|\s-\s*|\(|#)(\d{1,2})(?:v\d)?\b/i.exec(
      text
    ) ?? /\s(\d{1,2})(?:v\d)?\s*$/.exec(text);
  return match ? Number(match[1]) : null;
}

type Evidence = 'this' | 'pack' | 'maybe' | null;

function matchExplicitSpecialNumber(text: string, episodeNumber: number): Evidence | undefined {
  const numbered = /\bS00[ ]*E(\d{1,3})(?:[ ]*-[ ]*(?:S00)?E?(\d{1,3})(?!\d|[pi]))?/i.exec(text);
  if (numbered) {
    const [from, to] = [Number(numbered[1]), Number(numbered[2] ?? numbered[1])];
    if (episodeNumber < from || episodeNumber > to) return null;
    return to > from ? 'pack' : 'this';
  }
  return /\bS(?!00)\d{1,2}[ ]*E\d/i.test(text) ? null : undefined;
}

function matchNamedSpecial(name: string, text: string, special: Special): Evidence | undefined {
  const key = normalizeTitle(text);
  const named = special.names.find((n) => key.includes(normalizeTitle(n.title)));
  if (!named) return undefined;
  if (named.part === null) return 'this';
  const range = readEpisodeRange(text);
  if (range) return named.part >= range[0] && named.part <= range[1] ? 'pack' : null;
  const part = readPart(name);
  return part === null ? 'pack' : part === named.part ? 'this' : null;
}

function matchParsedSpecial(
  parsed: ParsedRelease,
  info: TitleInfo,
  episodeNumber: number
): Evidence | undefined {
  const read = parsed.series?.id === info.arrId ? (parsed.episodes ?? []) : [];
  if (read.length === 0 || !read.every((e) => e.seasonNumber === 0)) return undefined;
  if (!read.some((e) => e.episodeNumber === episodeNumber)) return null;
  return read.length > 1 ? 'pack' : 'this';
}

function matchGenericSpecialWord(text: string, info: TitleInfo, special: Special): Evidence {
  const rest = stripKnownTitles(text, info.names);
  const word = SPECIAL_WORD.exec(rest);
  if (!word && !/\bS00\b/i.test(rest)) return null;
  if (PACK_WORDS.test(rest) || readEpisodeRange(rest)) return 'pack';
  const number = word?.[1] ? Number(word[1]) : null;
  if (special.genericNumber !== undefined && number !== null) {
    return number === special.genericNumber ? 'this' : null;
  }
  if (special.isOnly) return 'this';
  return number === null ? 'maybe' : null;
}

/** How surely a name stands for a special. Null when it is something else. */
function readEvidence(
  name: string,
  parsed: ParsedRelease,
  info: TitleInfo,
  special: Special
): Evidence {
  const text = clean(name);
  const { episodeNumber } = special.episode;
  const checks = [
    () => matchExplicitSpecialNumber(text, episodeNumber),
    () => matchNamedSpecial(name, text, special),
    () => matchParsedSpecial(parsed, info, episodeNumber),
  ];
  for (const check of checks) {
    const result = check();
    if (result !== undefined) return result;
  }
  return matchGenericSpecialWord(text, info, special);
}

export interface SpecialContents {
  confirmed: boolean;
  /** How many videos a bigger release has, about. */
  packSize?: number;
}

/** Reads whether a release holds a special. Answers null when it does not. */
export function readSpecial(
  name: string,
  parsed: ParsedRelease,
  info: TitleInfo,
  special: Special
): SpecialContents | null {
  const text = clean(name);
  const key = normalizeTitle(text);
  const hasOwnName = special.names.some((n) => key.includes(normalizeTitle(n.title)));
  if (!hasOwnName) {
    if (parsed.series && parsed.series.id !== info.arrId) return null;
    // The word for a special ends the name of the series
    const marked = name.replace(TITLE_ENDS, '|$&');
    if (!parsed.series && findKnownTitles(marked, info.names).length === 0) return null;
  }
  const rest = stripKnownTitles(text, info.names);
  if (NO_EPISODE.test(rest) && !/\+/.test(rest)) return null;
  const evidence = readEvidence(name, parsed, info, special);
  if (!evidence) return null;
  if (evidence !== 'pack') return { confirmed: evidence === 'this' };

  const range = readEpisodeRange(text);
  const seasons = readSeasonRange(name);
  const one = /\bS(\d{1,2})\b/i.exec(text)?.[1];
  const held = seasons.length > 0 ? seasons : one ? [Number(one)] : [];
  const count = range
    ? range[1] - range[0] + 1
    : info.episodes.filter((e) => e.seasonNumber === 0 || held.includes(e.seasonNumber)).length;
  return { confirmed: hasOwnName || /\bS00\b/i.test(text), packSize: Math.max(2, count) };
}

const EXTRA_FOLDER = /(?:^|\/)(?:featurettes?|trailers?|samples?|nc|creditless|menus?|scans?)\//i;

/** Finds the one file of a torrent that is this special, or nothing when that is not sure. */
export function findSpecialFile(
  videos: QbitFileDto[],
  parsed: Map<number, ParsedRelease>,
  info: TitleInfo,
  special: Special,
  releaseTitle: string,
  isConfirmed: boolean
): QbitFileDto | undefined {
  const stem = (path: string) =>
    path
      .split('/')
      .pop()!
      .replace(/\.\w{2,4}$/, '');
  const real = videos.filter(
    (v) =>
      !EXTRA_FOLDER.test(v.name) &&
      !NO_EPISODE.test(stripKnownTitles(clean(stem(v.name)), info.names))
  );
  const largest = (found: QbitFileDto[]) => [...found].sort((a, b) => b.size - a.size)[0];
  const sure = real.filter(
    (v) => readEvidence(stem(v.name), parsed.get(v.index) ?? {}, info, special) === 'this'
  );
  if (sure.length > 0) return largest(sure);

  // "Lost Letters/01.mkv": the folder or the release has the name, the file only the number
  const parts = new Map(
    special.names.flatMap((n) => (n.part === null ? [] : [[normalizeTitle(n.title), n.part]]))
  );
  const numbered = real.filter((v) => {
    const folder = normalizeTitle(clean(`${releaseTitle} ${v.name}`));
    const part = [...parts].find(([title]) => folder.includes(title))?.[1];
    return (
      part !== undefined &&
      !/\bS\d{1,2}[ ._]*E\d/i.test(stem(v.name)) &&
      readBareNumber(stem(v.name)) === part
    );
  });
  if (numbered.length > 0) return largest(numbered);

  return isConfirmed && real.length === 1 ? real[0] : undefined;
}

function readBareNumber(name: string): number | null {
  const leading = /^\s*(\d{1,2})(?:v\d)?(?=[\s._)-]|$)/.exec(name);
  return leading ? Number(leading[1]) : readPart(name);
}
