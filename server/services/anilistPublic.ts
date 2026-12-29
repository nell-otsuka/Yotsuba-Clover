import { normalizeTitle } from './anilistMatcher.js';
import { fetchAniList } from './anilistRequest.js';
import { startedTogether } from './downloads/titleNames.js';
import type { DiscoverMediaDto, SeerrClient } from './seerrClient.js';

/** What AniList tells everyone, without anyone being signed in. */

export interface DatedEntry {
  format: string | null;
  title: { romaji: string | null; english: string | null; native: string | null };
  startDate: { year: number | null; month: number | null; day: number | null };
}

export type AnimeNode = DatedEntry & { id: number; type: string };

export const NODE_FIELDS =
  'id type format title { romaji english native } startDate { year month day }';
/** More are not allowed on one page. */
export const ANILIST_PAGE = 50;
const TIMEOUT_MS = 8000;

/** One page of anime. */
export async function askAniList<T>(
  query: string,
  variables: Record<string, unknown>,
  isBrowsing = false
): Promise<{ media: T[]; hasMore: boolean }> {
  const res = await fetchAniList({ query, variables, timeoutMs: TIMEOUT_MS, isBrowsing });
  if (!res.ok) throw new Error(`AniList error (${res.status})`);
  const json = (await res.json()) as {
    data?: { Page?: { media?: T[]; pageInfo?: { hasNextPage?: boolean } } };
  };
  const page = json.data?.Page;
  return { media: page?.media ?? [], hasMore: page?.pageInfo?.hasNextPage ?? false };
}

/** The first day of an entry, or blank when it is not known. */
export function startOf({ startDate }: Pick<DatedEntry, 'startDate'>): string {
  const { year, month, day } = startDate;
  if (!year || !month || !day) return '';
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

const SAME_DAYS_QUERY = `query ($after: FuzzyDateInt, $before: FuzzyDateInt) {
  Page(perPage: ${ANILIST_PAGE}) {
    media(
      type: ANIME, isAdult: false, format_not: MUSIC, sort: POPULARITY_DESC
      startDate_greater: $after, startDate_lesser: $before
    ) { ${NODE_FIELDS} }
  }
}`;

/** AniList writes days as numbers, like 20260401. */
export function toDayNumber(isoDay: string, shiftDays = 0): number {
  const day = new Date(Date.parse(isoDay) + shiftDays * 86_400_000);
  return Number(day.toISOString().slice(0, 10).replaceAll('-', ''));
}

/** Whether they share at least half of the shorter name in one piece. */
export function areNamesClose(a: string | null | undefined, b: string | null | undefined): boolean {
  const [short, long] = [a, b]
    .map((name) => normalizeTitle(name ?? '').replaceAll(' ', ''))
    .sort((x, y) => x.length - y.length);
  const needed = Math.ceil(short.length / 2);
  if (needed === 0) return false;
  for (let i = 0; i + needed <= short.length; i++) {
    if (long.includes(short.slice(i, i + needed))) return true;
  }
  return false;
}

/** The entries of a title that is not linked: a close name, and it began on the same day. */
export async function findUnlinkedEntries(title: {
  title: string;
  originalTitle?: string;
  releaseDate?: string;
}): Promise<number[]> {
  const { releaseDate = '' } = title;
  if (Number.isNaN(Date.parse(releaseDate))) return [];
  const { media } = await askAniList<AnimeNode>(SAME_DAYS_QUERY, {
    after: toDayNumber(releaseDate, -3),
    before: toDayNumber(releaseDate, 3),
  });
  return media
    .filter(
      (entry) =>
        startedTogether(releaseDate, startOf(entry)) &&
        (areNamesClose(entry.title.native, title.originalTitle) ||
          areNamesClose(entry.title.english ?? entry.title.romaji, title.title))
    )
    .map(({ id }) => id);
}

/** The title of an entry that is not linked: the same day, or the same name without another day. */
export async function findUnlinkedTitle(
  seerr: Pick<SeerrClient, 'search'>,
  entry: AnimeNode
): Promise<DiscoverMediaDto | null> {
  const day = startOf(entry);
  const names = [entry.title.native, entry.title.romaji, entry.title.english]
    .filter((name): name is string => Boolean(name))
    .map(normalizeTitle);
  const search = entry.title.native || entry.title.romaji;
  if (!search) return null;
  const format = entry.format === 'MOVIE' ? 'anime-movie' : 'anime-series';
  const { items } = await seerr.search(search);
  const sameKind = items.filter((item) => item.format === format);
  const sameName = ({ title, originalTitle = '' }: DiscoverMediaDto) =>
    [title, originalTitle].some((name) => names.includes(normalizeTitle(name)));
  const sameYear = ({ releaseDate }: DiscoverMediaDto) =>
    !releaseDate || !entry.startDate.year || releaseDate.startsWith(String(entry.startDate.year));
  return (
    sameKind.find((item) => startedTogether(day, item.releaseDate)) ??
    sameKind.find((item) => sameName(item) && sameYear(item)) ??
    null
  );
}
