import { describe, expect, it } from 'vitest';
import { JellyfinItemDto } from '../services/jellyfinClient.js';
import { sumSeriesBytes, toGB } from '../services/seriesSize.js';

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

describe('sumSeriesBytes', () => {
  it('adds up the first file of each episode, per series', () => {
    const sizes = sumSeriesBytes([
      episode('madoka', [1.5 * GB, 9 * GB]),
      episode('madoka', [2 * GB]),
      episode('other', [0.5 * GB]),
      episode('other', []),
      episode(undefined, [4 * GB]),
    ]);
    expect(toGB(sizes.get('madoka')!)).toBe(3.5);
    expect(toGB(sizes.get('other')!)).toBe(0.5);
    expect(sizes.size).toBe(2);
  });

  it('gives no size for nothing on disk', () => {
    expect(toGB(0)).toBeUndefined();
  });
});
