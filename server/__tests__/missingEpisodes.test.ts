import { describe, expect, it } from 'vitest';
import { JellyfinItemDto } from '../services/jellyfinClient.js';
import { listMissing } from '../services/missingEpisodes.js';

const known = (season: number, dates: string[]) =>
  dates.map((airDate, i) => ({ season, number: i + 1, airDate }));
const file = (season: number, number: number, date: string, last?: number) =>
  ({
    Id: `${season}-${number}`,
    Name: '',
    Type: 'Episode',
    ParentIndexNumber: season,
    IndexNumber: number,
    IndexNumberEnd: last,
    PremiereDate: `${date}T00:00:00Z`,
  }) as JellyfinItemDto;
const numbers = (...files: JellyfinItemDto[]) =>
  listMissing(
    [
      ...known(1, ['2020-01-05', '2020-01-12', '2020-01-19']),
      ...known(2, ['2022-01-02', '2022-01-09']),
    ],
    files
  )?.map(({ season, number }) => `${season}:${number}`);

describe('listMissing', () => {
  it('leaves out what is installed, also in one file', () => {
    expect(numbers(file(1, 1, '2020-01-04', 2))).toEqual(['1:3', '2:1', '2:2']);
    expect(numbers(file(0, 9, '2019-01-01'), file(2, 2, '2022-01-09'))).toHaveLength(4);
  });

  it('says nothing when the files are divided into other seasons', () => {
    // The third episode is the first of season 2 there
    expect(numbers(file(1, 1, '2020-01-05'), file(2, 1, '2020-01-19'))).toBeUndefined();
    expect(numbers(file(1, 4, '2022-01-02'))).toBeUndefined();
    expect(listMissing(undefined, [])).toBeUndefined();
  });
});
