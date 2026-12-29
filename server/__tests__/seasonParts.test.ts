import { describe, expect, it } from 'vitest';
import type { TitleInfo } from '../services/downloads/arrTitles.js';
import { matchAnimeEntriesToSeries } from '../services/downloads/arrTitleHelpers.js';
import { readRelease } from '../services/downloads/releaseReader.js';
import { listParts, readPartNumber } from '../services/downloads/seasonParts.js';
import { createEpisodes, createSplitSeries } from './helpers/downloads.js';

const count = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

function read(title: string, info: TitleInfo = createSplitSeries()) {
  const result = { guid: 'g', title, indexer: 'Site', size: 1, categories: [] };
  const release = readRelease(result as unknown as Parameters<typeof readRelease>[0], {}, info);
  return release && [release.seasons, release.episodes, release.confirmed];
}

describe('the halves of a season', () => {
  it('finds them by the break between them', () => {
    const { episodes } = createSplitSeries();
    expect(listParts(episodes, 1)).toEqual([{ from: 1, to: 12 }]);
    expect(listParts(episodes, 2)).toEqual([{ from: 1, to: 11 }, { from: 12, to: 24 }]);
    expect(listParts(createEpisodes([12], { airDateUtc: undefined }), 1)).toEqual([{ from: 1, to: 12 }]);
  });

  it('reads which part a name says', () => {
    const names: [string, number | null][] = [
      ['Paper Fox S2 Part 2 - 05', 2],
      ['Paper Fox S2 Part 2 - 5', 2],
      ['Paper_Fox_2nd_Cour_-_05', 2],
      ['Paper Fox Season 2 Cour 1 [Batch]', 1],
      ['Paper Fox S2 Part II (BD)', 2],
      ['Paper Fox S2 Part 1 + 2', null],
      ['Paper Fox S2 Part 1-2', null],
      ['Paper Fox S2 Part 1 & Part 2', null],
      ['Paper Fox S2 Parts 1 and 2', null],
      // The title of the episode
      ['Paper Fox S02E05 The Long Night Part 2 1080p', null],
      ['Paper Fox - 05 - The Long Night Part 2', null],
      ['Paper Fox S2', null],
    ];
    for (const [name, part] of names) expect([name, readPartNumber(name)]).toEqual([name, part]);
  });

  it('counts a second half on from the first one', () => {
    expect(read('[G] Paper Fox S2 Part 2 - 05 (1080p)')).toEqual([[2], [16], true]);
    expect(read('[G] Paper Fox S2 Part 2 - 17 (1080p)')).toEqual([[2], [17], true]);
    expect(read('[G] Paper Fox S2 Part 1 - 05 (1080p)')).toEqual([[2], [5], true]);
    expect(read('[G] Paper Fox S2 - 05 (1080p)')).toEqual([[2], [5], true]);
  });

  it('says when it is not sure', () => {
    // 12 is the first of the second half, or its last but one
    expect(read('[G] Paper Fox S2 Part 2 - 12 (1080p)')).toEqual([[2], [12], false]);
    expect(read('[G] Paper Fox S2 Part 3 - 05 (1080p)')).toEqual([[2], [5], false]);
  });

  it('does not take one half for the whole season', () => {
    expect(read('[G] Paper Fox Season 2 Part 2 (BD 1080p)')).toEqual([[2], count(12, 24), true]);
    expect(read('[G] Paper Fox Season 2 Part 1 (BD 1080p)')).toEqual([[2], count(1, 11), true]);
    expect(read('[G] Paper Fox Season 2 Part 1 + Part 2 (BD 1080p)')).toEqual([[2], null, true]);
    expect(read('[G] Paper Fox Season 2 (BD 1080p)')).toEqual([[2], null, true]);
  });

  it('knows the own name of a second half from AniList', () => {
    const info = createSplitSeries();
    const entry = (title: string, startDate: string, format: string) => ({
      id: 1, format, episodes: null, titles: [title], startDate, endDate: '',
    });
    const { found } = matchAnimeEntriesToSeries(
      [
        entry('Paper Fox: Winter Letters', '2021-07-04', 'TV'),
        // Starts on the same day, and in the middle of the half
        entry('Paper Fox Mini', '2021-07-04', 'ONA'),
        entry('Paper Fox Garden', '2021-07-18', 'TV'),
      ],
      info.names,
      null,
      info.episodes
    );
    expect(found).toEqual([{ title: 'Paper Fox: Winter Letters', season: 2, startsAt: 12 }]);
    const named = { ...info, names: [...info.names, ...found] };
    expect(read('[G] Paper Fox: Winter Letters - 03 (1080p)', named)).toEqual([[2], [14], true]);
    expect(read('[G] Paper Fox: Winter Letters (BD 1080p)', named)).toEqual([[2], count(12, 24), true]);
  });
});
