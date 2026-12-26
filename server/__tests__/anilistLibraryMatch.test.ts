import { describe, expect, it } from 'vitest';
import {
  AniListIndex,
  isSeen,
  LibraryTitle,
  ListEntry,
  matchTitle,
  partOf,
} from '../services/anilistLibraryMatch.js';
import { normalizeTitle } from '../services/anilistMatcher.js';

function entry(id: number, title: string, startDate: string, extra: Partial<ListEntry> = {}) {
  return {
    id,
    title,
    startDate,
    names: [normalizeTitle(title)],
    status: 'COMPLETED',
    progress: 12,
    episodes: 12,
    format: 'TV',
    year: Number(startDate.slice(0, 4)),
    seenAt: '2023-05-01T12:00:00.000Z',
    cover: null,
    neighbours: [],
    ...extra,
  } as ListEntry;
}

/** A weekly show. Each season is its first day and its episode numbers. */
function show(seasons: Record<number, [string, number[]]>, extra: Partial<LibraryTitle> = {}) {
  return {
    id: 'jf-a',
    key: 'tmdb-tv-9',
    name: 'Paper Fox',
    year: Number(seasons[1]?.[0].slice(0, 4)) || 2021,
    isMovie: false,
    episodes: Object.entries(seasons).flatMap(([season, [start, numbers]]) =>
      numbers.map((number) => ({
        itemId: `s${season}e${number}`,
        season: Number(season),
        number,
        lastNumber: number,
        airDate: new Date(Date.parse(start) + (number - 1) * 7 * 86_400_000)
          .toISOString()
          .slice(0, 10),
      }))
    ),
    ...extra,
  } as LibraryTitle;
}

const upTo = (n: number, from = 1) => Array.from({ length: n - from + 1 }, (_, i) => from + i);
const match = (title: LibraryTitle, entries: ListEntry[], saved = {}) =>
  matchTitle(title, new AniListIndex(entries), saved);
const brief = (title: LibraryTitle, entries: ListEntry[], saved = {}) =>
  match(title, entries, saved).parts.map((p) => [p.season, p.startsAt, p.mediaId]);

describe('matching the library with a list', () => {
  const first = entry(1, 'Paper Fox', '2021-01-08', { neighbours: [2] });
  const second = entry(2, 'The Fox Returns', '2022-04-08', { neighbours: [1] });

  it('finds later seasons by the day they started, whatever they are called', () => {
    const title = show({ 1: ['2021-01-08', upTo(12)], 2: ['2022-04-09', upTo(12)] });
    expect(brief(title, [first, second])).toEqual([
      [1, 1, 1],
      [2, 1, 2],
    ]);
    expect(Object.keys(match(title, [first, second]).found)).toEqual([
      'tmdb-tv-9:1',
      'tmdb-tv-9:2',
    ]);
  });

  it('splits a season that is two entries on AniList', () => {
    const title = show({ 1: ['2021-01-08', upTo(24)] });
    const half = entry(3, 'Paper Fox Part 2', '2021-04-02', { status: 'CURRENT', progress: 4 });
    const { parts, found } = match(title, [first, half]);
    expect(parts.map((p) => [p.startsAt, p.mediaId])).toEqual([
      [1, 1],
      [13, 3],
    ]);
    expect(found['tmdb-tv-9:1@13']).toMatchObject({ mediaId: 3, startsAt: 13, confirmed: false });
    const seen = title.episodes.filter((ep) => isSeen(partOf(parts, ep), ep));
    expect(seen.map((ep) => ep.number)).toEqual(upTo(16));
  });

  it('follows seasons that keep counting', () => {
    const title = show({ 1: ['2021-01-08', upTo(12)], 2: ['2022-01-14', upTo(24, 13)] });
    expect(brief(title, [first, { ...second, startDate: '2022-04-08' }])).toEqual([
      [1, 1, 1],
      [2, 13, 2],
    ]);
  });

  it('follows one entry through the seasons of a long series', () => {
    const seasons = {
      1: ['2021-01-08', upTo(3)],
      2: ['2022-01-07', upTo(4)],
      3: ['2023-01-06', upTo(5)],
    };
    const title = show(seasons as Record<number, [string, number[]]>, { isWhole: true });
    const long = entry(1, 'Paper Fox', '2021-01-08', {
      status: 'DROPPED',
      progress: 5,
      episodes: null,
    });
    const { parts, found } = match(title, [long]);
    expect(parts.map((p) => [p.season, p.startsAt])).toEqual([
      [1, 1],
      [2, -2],
      [3, -6],
    ]);
    const seen = title.episodes.filter((ep) => isSeen(partOf(parts, ep), ep));
    expect(seen.map((ep) => ep.itemId)).toEqual(['s1e1', 's1e2', 's1e3', 's2e1', 's2e2']);
    expect(Object.keys(found)).toEqual(['tmdb-tv-9:1']);

    // One recap more than here is no next season
    expect(brief(title, [{ ...long, episodes: 4 }])).toEqual([[1, 1, 1]]);
    // Without the whole list, the count is not known
    expect(brief({ ...title, isWhole: false }, [long])).toEqual([[1, 1, 1]]);
  });

  it('does not take a small extra or another series for the season', () => {
    const title = show({ 1: ['2021-01-08', upTo(12)] });
    const extra = entry(4, 'Paper Fox Break Time', '2021-01-08', { format: 'ONA' });
    const other = entry(5, 'Tin Garden', '2021-01-08');
    const remake = entry(6, 'Paper Fox', '1999-01-08');
    expect(brief(title, [extra, other, remake])).toEqual([]);
  });

  it('does not guess the start when only a later episode of a one-day release is there', () => {
    const title = show({ 2: ['2022-04-08', [5]] });
    title.episodes[0].airDate = '2022-04-08';
    const result = match(title, [first, second]);
    expect(result.parts).toEqual([]);
    expect(result.unsure).toEqual([2]);
  });

  it('asks only when the season probably is on the list', () => {
    const title = show({ 1: ['2021-01-08', upTo(12)], 2: ['2022-08-01', upTo(3)] });
    expect(match(title, [first]).unsure).toEqual([]);
    expect(match(title, [first, second]).unsure).toEqual([2]);
    expect(match(title, [first, { ...second, status: 'PLANNING' }]).unsure).toEqual([]);
  });

  it('puts choices of the user first', () => {
    const title = show({ 1: ['2021-01-08', upTo(12)] });
    const chosen = { mediaId: 2, localTitle: '', season: 1, confirmed: true };
    expect(brief(title, [first, second], { 'tmdb-tv-9:1': chosen })).toEqual([[1, 1, 2]]);
    const ignored = { ...chosen, mediaId: null };
    expect(brief(title, [first, second], { 'jf-a:1': ignored })).toEqual([[1, 1, null]]);
  });

  it('matches movies by name and year, or by day when the names differ a little', () => {
    const movie = show(
      { 1: ['2020-10-16', [1]] },
      { isMovie: true, name: 'Paper Fox The Movie: Night Train', airDate: '2020-10-16', year: 2020 }
    );
    const listed = entry(7, 'Paper Fox Movie: Night Train', '2020-10-16', { format: 'MOVIE' });
    const other = entry(8, 'Glass Orchard', '2020-10-16', { format: 'MOVIE' });
    expect(brief(movie, [listed, other])).toEqual([[1, 1, 7]]);
    expect(brief(movie, [other])).toEqual([]);
  });

  it('counts what was seen by status', () => {
    const title = show({ 1: ['2021-01-08', upTo(14)] });
    const seen = (patch: Partial<ListEntry>) => {
      const { parts } = match(title, [{ ...first, ...patch }]);
      return title.episodes.filter((ep) => isSeen(partOf(parts, ep), ep)).length;
    };
    expect(seen({ status: 'COMPLETED' })).toBe(12);
    expect(seen({ status: 'REPEATING', progress: 2 })).toBe(12);
    expect(seen({ status: 'DROPPED', progress: 3 })).toBe(3);
    expect(seen({ status: 'PLANNING', progress: 0 })).toBe(0);
    const double = { ...title.episodes[2], lastNumber: 4 };
    const { parts } = match(title, [{ ...first, status: 'CURRENT', progress: 3 }]);
    expect(isSeen(partOf(parts, double), double)).toBe(false);
  });
});
