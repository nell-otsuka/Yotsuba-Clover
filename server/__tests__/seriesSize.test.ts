import { describe, expect, it } from 'vitest';
import { JellyfinItemDto } from '../services/jellyfinClient.js';
import { groupBySeries, sumGB } from '../services/seriesSize.js';

const GB = 1024 ** 3;
const episode = (seriesId: string | undefined, sizes: number[]): JellyfinItemDto => ({
  Id: Math.random().toString(),
  Name: 'Episode',
  Type: 'Episode',
  SeriesId: seriesId,
  MediaSources: sizes.map((Size, i) => ({
    Id: String(i),
    Size,
  })) as JellyfinItemDto['MediaSources'],
});

describe('series size', () => {
  it('adds up the first file of each episode, per series', () => {
    const groups = groupBySeries([
      episode('madoka', [1.5 * GB, 9 * GB]),
      episode('madoka', [2 * GB]),
      episode('other', [0.5 * GB]),
      episode('other', []),
      episode(undefined, [4 * GB]),
    ]);
    expect(sumGB(groups.get('madoka')!)).toBe(3.5);
    expect(sumGB(groups.get('other')!)).toBe(0.5);
    expect(groups.size).toBe(2);
  });

  it('gives no size for nothing on disk', () => {
    expect(sumGB([])).toBeUndefined();
  });
});
