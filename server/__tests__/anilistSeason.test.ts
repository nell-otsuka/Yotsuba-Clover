import { describe, expect, it } from 'vitest';
import { AniListEntry, AniListStatus } from '../services/anilistProgress.js';
import { joinEntries, SeasonPart, splitEdit } from '../services/anilistSeason.js';

type Short = [AniListStatus, number, number?, number?] | null;

const toEntry = (short: Short): AniListEntry | null =>
  short && { status: short[0], progress: short[1], repeat: short[2] ?? 0, score: short[3] ?? 0 };

/** A season of twelve episodes that AniList has in two halves. */
const season = (first: Short, second: Short): SeasonPart[] => [
  { mediaId: 1, offset: 0, episodes: 6, entry: toEntry(first) },
  { mediaId: 2, offset: 6, episodes: 6, entry: toEntry(second) },
];

/** What both halves say after a change. */
const change = (parts: SeasonPart[], to: NonNullable<Short>) => {
  const { edits, seen } = splitEdit(toEntry(to) as Required<AniListEntry>, parts);
  const after = parts.map((part) => ({ ...part, entry: edits.get(part.mediaId) ?? part.entry }));
  return { edits, seen, after, joined: joinEntries(after) };
};

describe('a season that is two entries on AniList', () => {
  it.each<[Short, Short, Short]>([
    [null, null, null],
    [['PLANNING', 0], null, ['PLANNING', 0]],
    [['CURRENT', 4], null, ['CURRENT', 4]],
    [['COMPLETED', 6], null, ['CURRENT', 6]],
    [['COMPLETED', 6], ['PLANNING', 0], ['PLANNING', 6]],
    [['COMPLETED', 6], ['CURRENT', 2], ['CURRENT', 8]],
    [['COMPLETED', 6], ['DROPPED', 2], ['DROPPED', 8]],
    [['COMPLETED', 6, 0, 8], ['COMPLETED', 6], ['COMPLETED', 12, 0, 8]],
    [null, ['CURRENT', 3], ['CURRENT', 9]],
    [['REPEATING', 3], ['COMPLETED', 6], ['REPEATING', 3]],
    [['COMPLETED', 6, 1], ['REPEATING', 2], ['REPEATING', 8]],
    [['COMPLETED', 6, 1], ['COMPLETED', 6, 1], ['COMPLETED', 12, 1]],
  ])('is one entry here: %j and %j', (first, second, whole) => {
    expect(joinEntries(season(first, second))).toEqual(toEntry(whole));
  });

  it('shows exactly what was set, wherever it was before', () => {
    const states: Short[] = [null, ['PLANNING', 0], ['CURRENT', 3], ['COMPLETED', 6, 1, 7]];
    const wanted: NonNullable<Short>[] = [
      ['PLANNING', 0],
      ['CURRENT', 0],
      ['CURRENT', 6],
      ['CURRENT', 9, 0, 8],
      ['PAUSED', 4],
      ['DROPPED', 7],
      ['REPEATING', 0, 1],
      ['REPEATING', 6, 1],
      ['REPEATING', 10, 2],
      ['COMPLETED', 12, 2, 9],
    ];
    for (const first of states) {
      for (const second of states) {
        for (const to of wanted) {
          const { joined } = change(season(first, second), to);
          expect(joined, JSON.stringify([first, second, to])).toMatchObject({
            ...{ status: to[0], progress: to[1], repeat: to[2] ?? 0 },
          });
        }
      }
    }
  });

  it('only changes what has to change', () => {
    const watching = season(['COMPLETED', 6], ['CURRENT', 2]);
    expect([...change(watching, ['CURRENT', 9]).edits.keys()]).toEqual([2]);
    expect(change(watching, ['CURRENT', 8]).edits.size).toBe(0);
    // The second half is not on the list before it is reached
    expect([...change(season(['CURRENT', 2], null), ['CURRENT', 5]).edits.keys()]).toEqual([1]);
  });

  it('counts a rewatch once, through both halves', () => {
    const start = change(season(['COMPLETED', 6], ['COMPLETED', 6]), ['REPEATING', 0]);
    expect(start.after.map((p) => p.entry?.status)).toEqual(['REPEATING', 'COMPLETED']);
    const middle = change(start.after, ['REPEATING', 7]);
    expect(middle.after.map((p) => p.entry)).toMatchObject([
      { status: 'COMPLETED', repeat: 1 },
      { status: 'REPEATING', progress: 1, repeat: 0 },
    ]);
    expect(middle.seen).toEqual([1]);
    const end = change(middle.after, ['COMPLETED', 12, 1]);
    expect(end.after.map((p) => p.entry?.repeat)).toEqual([1, 1]);
    expect(end.seen).toEqual([1, 2]);
  });
});
