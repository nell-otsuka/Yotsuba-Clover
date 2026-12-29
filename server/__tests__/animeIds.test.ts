import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnimeIds, indexAnimeList } from '../services/animeIds.js';
import { type RawAnimeList, readAnimeList } from '../services/animeList.js';

const DAY = 24 * 60 * 60_000;
const spansOf = (raw: RawAnimeList, id = 1) =>
  readAnimeList(raw)[id]?.places.flatMap((p) => p.spans.map((s) => [p.season, s.entry, s.season]));
const placed = (episodes: Record<string, string>, season = 1) =>
  spansOf({ 'anilist:1': { [`tvdb_show:5:s${season}`]: episodes } });

describe('readAnimeList', () => {
  it('reads every way episodes are written', () => {
    expect(placed({ '1-12': '13-24' })).toEqual([[1, [1, 12], [[13, 24]]]]);
    expect(placed({ '3': '7' })).toEqual([[1, [3, 3], [[7, 7]]]]);
    expect(placed({ '10-': '1-' })).toEqual([[1, [10, null], [[1, null]]]]);
    expect(placed({ '1-3': '7,13-14' }, 0)).toEqual([[0, [1, 3], [[7, 7], [13, 14]]]]);
  });

  it('goes by the lengths when one episode is several, whatever the ratio says', () => {
    expect(placed({ '1-4': '1-2|2' })).toHaveLength(1);
    expect(placed({ '1-51': '1-102|-2' })).toHaveLength(1);
    expect(placed({ '11-13': '22-28' })).toBeUndefined();
    expect(placed({ '1-12': '1-' })).toBeUndefined();
    expect(placed({ x: '1', '1': 'y' })).toBeUndefined();
  });

  it('leaves out an episode that is in the season before already', () => {
    const raw = {
      'anilist:1': {
        'tvdb_show:5:s1': { '1-13': '1-13' },
        'tvdb_show:5:s2': { '13-20': '1-7' },
      },
    };
    expect(spansOf(raw)).toEqual([[1, [1, 13], [[1, 13]]], [2, [14, 20], [[1, 7]]]]);
  });
});

describe('indexAnimeList', () => {
  const index = (raw: RawAnimeList) => indexAnimeList(readAnimeList(raw));
  const all = { '1-12': '1-12' };

  it('knows the title of an entry, and TMDB also through another season', () => {
    const { titles } = index({
      'anilist:1': { 'tvdb_show:5:s1': all, 'tmdb_show:50:s1': all },
      'anilist:2': { 'tvdb_show:5:s2': all },
      'anilist:3': { 'tvdb_show:6:s1': all },
      'mal:4': { 'tmdb_show:50:s1': all },
    });
    expect(titles).toEqual({ 'tv:50': [1, 2] });
  });

  it('takes a movie for a movie, also when it is a special of its series', () => {
    const { titles } = index({
      'anilist:1': { 'tmdb_movie:9': { '1': '1' }, 'tmdb_show:50:s0': { '1': '4' } },
      // A season that was also shown as a movie
      'anilist:2': { 'tmdb_movie:8': { '1': '1' }, 'tmdb_show:50:s1': all },
    });
    expect(titles).toEqual({ 'movie:9': [1], 'tv:50': [2] });
  });

  it('knows where an entry starts, also when the two sites count differently', () => {
    const { places } = index({
      'anilist:1': { 'tvdb_show:5:s2': all, 'tmdb_show:50:s2': all },
      'anilist:2': { 'tvdb_show:5:s3': all, 'tmdb_show:50:s1': { '1-12': '48-59' } },
      // Its first episode is a special on TheTVDB
      'anilist:3': { 'tvdb_show:5:s0': { '1': '7' }, 'tvdb_show:5:s4': { '2-13': '1-12' } },
    });
    expect(places).toEqual({
      1: [{ season: 2, offset: 0 }],
      2: [{ season: 3, offset: 0 }, { season: 1, offset: 47 }],
      3: [{ season: 4, offset: -1 }],
    });
  });
});

describe('AnimeIds', () => {
  let dir: string;
  const fetchMock = vi.fn();
  const listOf = (id: number) => ({ [`anilist:${id}`]: { 'tmdb_show:1:s1': { '1-12': '1-12' } } });

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-ids-'));
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.stubGlobal('fetch', fetchMock.mockReset());
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('loads the list again after a day and goes on with the old one until then', async () => {
    fetchMock.mockResolvedValueOnce(Response.json(listOf(10)));
    const ids = new AnimeIds(dir);
    expect(await ids.findEntries('tv:1')).toEqual([10]);
    vi.setSystemTime(Date.now() + DAY - 1000);
    await ids.findEntries('tv:1');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    vi.setSystemTime(Date.now() + 2000);
    fetchMock.mockResolvedValueOnce(Response.json(listOf(11)));
    expect(await ids.findEntries('tv:1')).toEqual([10]);
    await vi.waitFor(() => expect(ids.listEntries('tv:1')).toEqual([11]));
    expect(ids.findTitle(10)).toBeUndefined();
  });

  it('keeps the list from before an update while the new one cannot be loaded', async () => {
    const old = { savedAt: new Date().toISOString(), titles: { 'tv:1': [7] }, places: { 7: [] } };
    fs.writeFileSync(path.join(dir, 'anime-ids.json'), JSON.stringify(old));
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    const ids = new AnimeIds(dir);
    expect(await ids.findPlaces('tv:1')).toEqual([{ id: 7, places: [] }]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(ids.findTitle(7)).toBe('tv:1');
  });
});
