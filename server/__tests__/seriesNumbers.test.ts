import { describe, expect, it, vi } from 'vitest';
import { SeriesNumbers } from '../services/seriesNumbers.js';

describe('SeriesNumbers', () => {
  const series = [{ tvdbId: 1, tmdbId: 10 }, { tvdbId: 2, tmdbId: 0 }, { tvdbId: 2 }, { tvdbId: 3 }, { tvdbId: 4 }];
  const create = (isOn: boolean) => {
    const seerr = {
      isOn,
      getTvdbId: vi.fn(async () => 5),
      findTmdbId: vi.fn(async (tvdbId: number) => {
        if (tvdbId === 4) throw new Error('Seerr does not answer');
        return tvdbId === 2 ? 20 : undefined;
      }),
    };
    const ids = {
      load: async () => {},
      findTvdb: (key: string) => (key === 'tv:30' ? 3 : undefined),
      findTmdb: (tvdbId: number) => (tvdbId === 3 ? 30 : undefined),
    };
    return { seerr, numbers: new SeriesNumbers(seerr, ids) };
  };

  it('asks Seerr once for each series without a number, and keeps the others', async () => {
    const { seerr, numbers } = create(true);
    expect((await numbers.fill(series)).map(({ tmdbId }) => tmdbId)).toEqual([10, 20, 20, undefined, undefined]);
    expect(seerr.findTmdbId.mock.calls).toEqual([[2], [3], [4]]);
    expect(await numbers.findTvdb(30)).toBe(5);
  });

  it('goes by the ID list without Seerr', async () => {
    const { seerr, numbers } = create(false);
    expect((await numbers.fill(series)).map(({ tmdbId }) => tmdbId)).toEqual([10, undefined, undefined, 30, undefined]);
    const request = vi.fn(async () => [{ tvdbId: 9, tmdbId: 90 }]);
    const sonarr = { sources: ['sonarr' as const], request: request as never };
    expect(await numbers.findTmdb(9, sonarr)).toBe(90);
    expect(await numbers.findTmdb(9, { ...sonarr, sources: [] })).toBeUndefined();
    expect(request.mock.calls).toEqual([['sonarr', 'series/lookup?term=tvdb:9']]);
    expect([await numbers.findTvdb(30), await numbers.findTvdb(31)]).toEqual([3, undefined]);
    expect([...seerr.findTmdbId.mock.calls, ...seerr.getTvdbId.mock.calls]).toEqual([]);
  });
});
