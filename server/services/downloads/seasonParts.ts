import type { ArrEpisode, TitleInfo } from './arrTitles.js';
import { normalizeTitle, stripKnownTitles } from './releaseName.js';

/** A season can come out in two halves. The second one starts after a break of weeks. */
const BREAK_MS = 28 * 86_400_000;

const PART = String.raw`(?:(?:part|cour)[ ._-]?(\d|i{1,3}|one|two|three)\b|(\d)(?:st|nd|rd|th)[ ._-]cour\b)`;
const SEVERAL_PARTS = new RegExp(
  String.raw`\b(?:parts|cours)\b|${PART}(?:\s*(?:[+&,~/]|and|to)\s*(?:(?:part|cour)\b|\d(?!\d))|\s*-\s*(?:part|cour)\b|-\d(?!\d))`,
  'i'
);
/** What comes after the number of an episode is its title, and that can have parts too. */
const EPISODE_NUMBER = /\bS\d{1,2}[ ._]*E\d|\s-\s*(?:EP?)?\d{1,4}(?:v\d)?(?=[\s[(.]|$)/i;
const ONE_PART = new RegExp(String.raw`\b${PART}`, 'gi');
const WORDS: Record<string, number> = { i: 1, ii: 2, iii: 3, one: 1, two: 2, three: 3 };

export interface SeasonPart {
  from: number;
  /** The last known episode. */
  to: number;
}

const airedAt = (e: ArrEpisode) => Date.parse(e.airDateUtc || e.airDate || '');

/** The parts of a season by its breaks. One part when there was none. */
export function listParts(episodes: ArrEpisode[], season: number): SeasonPart[] {
  const parts: SeasonPart[] = [];
  let last = NaN;
  const inSeason = episodes
    .filter((e) => e.seasonNumber === season)
    .sort((a, b) => a.episodeNumber - b.episodeNumber);
  for (const episode of inSeason) {
    const at = airedAt(episode);
    if (parts.length === 0 || at - last >= BREAK_MS) {
      parts.push({ from: episode.episodeNumber, to: episode.episodeNumber });
    } else {
      parts[parts.length - 1].to = episode.episodeNumber;
    }
    if (!Number.isNaN(at)) last = at;
  }
  return parts;
}

/** "Part 2" or "2nd Cour". Null without one, or when it names several. */
export function readPartNumber(name: string): number | null {
  const [text] = name.replace(/_/g, ' ').split(EPISODE_NUMBER);
  if (SEVERAL_PARTS.test(text)) return null;
  const found = new Set(
    [...text.matchAll(ONE_PART)].map(([, part, ordinal]) =>
      ordinal ? Number(ordinal) : (WORDS[part.toLowerCase()] ?? Number(part))
    )
  );
  return found.size === 1 ? [...found][0] : null;
}

/** The part of the season that a name says, "unknown" when the season has no such part. */
export function findNamedPart(
  name: string,
  season: number,
  info: Pick<TitleInfo, 'names' | 'episodes'>
): SeasonPart | 'unknown' | null {
  const text = normalizeTitle(name);
  const [title] = info.names
    .filter((n) => n.season === season && n.startsAt && text.includes(normalizeTitle(n.title)))
    .sort((a, b) => b.title.length - a.title.length);
  const number = title ? null : readPartNumber(stripKnownTitles(name, info.names));
  if (!title && number === null) return null;
  const parts = listParts(info.episodes, season);
  const part = title ? parts.find((p) => p.from === title.startsAt) : parts[number! - 1];
  // A first part without a second one is the season so far
  return part && (parts.length > 1 || number === 1) ? part : 'unknown';
}

/**
 * Releases of a second half count from 1 again or go on from the first half. Null when the
 * numbers fit neither, or both.
 */
export function numberInPart(numbers: number[], { from, to }: SeasonPart): number[] | null {
  const [first, last] = [Math.min(...numbers), Math.max(...numbers)];
  const canGoOn = first >= from && last <= to;
  const canRestart = last + from - 1 <= to;
  if (from === 1) return canGoOn ? numbers : null;
  if (canGoOn === canRestart) return null;
  return canGoOn ? numbers : numbers.map((n) => n + from - 1);
}

/** The files of one half show together whether they count from 1 again. */
export function placeFilesInParts<File extends { name: string }>(
  read: Map<File, ArrEpisode[]>,
  info: Pick<TitleInfo, 'names' | 'episodes'>,
  release: { title: string; seasons: number[] }
): Map<File, ArrEpisode[]> {
  const groups = new Map<string, { part: SeasonPart; season: number; files: File[] }>();
  for (const [file, episodes] of read) {
    const season = episodes[0]?.seasonNumber;
    if (!season) continue;
    const texts = file.name.split('/').reverse();
    if (release.seasons.length === 1 && release.seasons[0] === season) texts.push(release.title);
    const part = texts.map((text) => findNamedPart(text, season, info)).find(Boolean);
    if (!part || part === 'unknown') continue;
    const key = `${season}:${part.from}`;
    const group = groups.get(key) ?? { part, season, files: [] };
    group.files.push(file);
    groups.set(key, group);
  }
  const placed = new Map(read);
  for (const { part, season, files } of groups.values()) {
    const numbers = files.flatMap((f) => read.get(f)!.map((e) => e.episodeNumber));
    const inPart = numberInPart(numbers, part);
    if (!inPart || inPart[0] === numbers[0]) continue;
    const moved = inPart[0] - numbers[0];
    for (const file of files) {
      const own = read.get(file)!.map((e) => e.episodeNumber + moved);
      const isOwn = (e: ArrEpisode) => e.seasonNumber === season && own.includes(e.episodeNumber);
      placed.set(file, info.episodes.filter(isOwn));
    }
  }
  return placed;
}
