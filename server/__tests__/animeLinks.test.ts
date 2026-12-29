import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnimeLinks } from '../services/animeLinks.js';
import { AnimeSeries } from '../services/animeSeries.js';
import { countOn, findStartByDay } from '../services/animeStart.js';
import type { AnimeFacts } from '../store/animeFactsStore.js';

const facts = (id: number, change: Partial<AnimeFacts> = {}): AnimeFacts => ({
  id, title: `Name ${id}`, native: `原題${id}`, format: 'TV', status: 'RELEASING', rating: 0, overview: '',
  genres: [], studios: [], startDate: '2026-04-05', endDate: '', poster: '', backdrop: '', relations: [],
  refreshedAt: '', ...change,
});

/** One episode each week. */
const weekly = (season: number, count: number, from: string, first = 1) =>
  Array.from({ length: count }, (_, i) => ({
    season,
    number: first + i,
    airDate: new Date(Date.parse(from) + i * 7 * 86_400_000).toISOString().slice(0, 10),
  }));

describe('findStartByDay', () => {
  const halves = [...weekly(1, 12, '2026-01-04'), ...weekly(1, 12, '2026-07-05', 13)];

  it('takes a season that begins around that day, otherwise the episode of that day', () => {
    const both = [...halves, ...weekly(2, 12, '2027-01-10')];
    expect(findStartByDay(both, '2027-01-03')).toMatchObject({ season: 2, number: 1 });
    expect(findStartByDay(both, '2026-07-04')).toMatchObject({ season: 1, number: 13 });
  });

  it('finds nothing by a day in between, a special, or half a date', () => {
    expect(findStartByDay(halves, '2026-07-01')).toBeUndefined();
    expect(findStartByDay(weekly(0, 1, '2026-07-05'), '2026-07-05')).toBeUndefined();
    expect(findStartByDay(halves, '2026-07')).toBeUndefined();
  });
});

describe('countOn', () => {
  const show = { site: 'tvdb', id: 5 } as const;
  const episodes = [...weekly(1, 4, '2026-01-04'), ...weekly(2, 4, '2026-04-05')];

  it('goes on into the next season for as many episodes as there are', () => {
    expect(countOn(show, { season: 1, number: 3 }, episodes, 5).map((p) => [p.season, p.spans])).toEqual([
      [1, [{ entry: [1, 2], season: [[3, 4]] }]],
      [2, [{ entry: [3, 5], season: [[1, 3]] }]],
    ]);
  });

  it('stays open while nobody knows how many there will be', () => {
    expect(countOn(show, { season: 2, number: 1 }, episodes)[0].spans).toEqual([
      { entry: [1, null], season: [[1, null]] },
    ]);
  });
});

describe('AnimeLinks', () => {
  let dir: string;
  const known = new Map<number, AnimeFacts>();
  const listed: Record<number, string> = {};
  const search = vi.fn();
  const getMediaDetail = vi.fn();
  const refresh = vi.fn(async () => {});
  const factsStore = { get: (id: number) => known.get(id), refresh };
  const create = () =>
    new AnimeLinks(dir, {
      ids: { load: async () => {}, findTitle: (id) => listed[id] },
      facts: factsStore,
      seerr: { isOn: true, search, getMediaDetail } as never,
    });

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'links-'));
    known.clear();
    for (const id of Object.keys(listed)) delete listed[Number(id)];
    search.mockReset().mockResolvedValue({ items: [] });
    getMediaDetail.mockReset().mockResolvedValue({ episodes: [] });
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('follows sequels until one is in the list, and only when it began in that series', async () => {
    listed[1] = 'tv:10';
    known.set(1, facts(1));
    known.set(2, facts(2, { relations: [{ id: 1, type: 'PREQUEL' }] }));
    known.set(3, facts(3, { startDate: '2027-01-10', relations: [{ id: 2, type: 'PREQUEL' }] }));
    getMediaDetail.mockResolvedValue({ episodes: weekly(3, 2, '2027-01-10') });
    expect(await create().find(3)).toEqual({ key: 'tv:10', source: 'sequel' });
    // Kept for the next start of the server
    expect(create().get(3)).toEqual({ key: 'tv:10', source: 'sequel' });
    expect(await create().find(2)).toBeNull();
  });

  it('does not follow side stories', async () => {
    listed[1] = 'tv:10';
    known.set(2, facts(2, { relations: [{ id: 1, type: 'PARENT' }, { id: 1, type: 'SIDE_STORY' }] }));
    getMediaDetail.mockResolvedValue({ episodes: weekly(1, 2, '2026-04-05') });
    expect(await create().find(2)).toBeNull();
    expect(getMediaDetail).not.toHaveBeenCalled();
  });

  it('takes the same name and year only when there is one', async () => {
    known.set(4, facts(4));
    known.set(5, facts(5));
    const hit = (tmdbId: number, change = {}) => ({
      tmdbId, format: 'anime-series', title: 'Name 4', releaseDate: '2026-04-05', ...change,
    });
    search.mockResolvedValue({
      items: [hit(40), hit(41, { releaseDate: '2019-01-01' }), hit(42, { format: 'anime-movie' }), hit(43, { title: 'Name 4 Extra' })],
    });
    expect(await create().find(4)).toEqual({ key: 'tv:40', source: 'name' });
    search.mockResolvedValue({ items: [hit(50, { title: 'Name 5' }), hit(51, { originalTitle: '原題5' })] });
    expect(await create().find(5)).toBeNull();
  });

  it('looks again after a day, but at once when AniList did not answer', async () => {
    const links = create();
    await expect(links.find(6)).rejects.toThrow('AniList does not answer');
    known.set(6, facts(6));
    expect(await links.find(6)).toBeNull();
    expect(await links.find(6)).toBeNull();
    expect(search).toHaveBeenCalledTimes(1);
    vi.useFakeTimers({ now: Date.now() + 25 * 60 * 60_000 });
    await links.find(6);
    vi.useRealTimers();
    expect(search).toHaveBeenCalledTimes(2);
  });

  it('puts what an admin picked before the list, until it is taken back', () => {
    listed[1] = 'tv:10';
    const links = create();
    links.pick(1, 'tv:99');
    expect(links.get(1)).toEqual({ key: 'tv:99', source: 'admin' });
    expect(links.listOwn('tv:99')).toEqual([1]);
    links.pick(1, null);
    expect(links.get(1)).toEqual({ key: 'tv:10', source: 'list' });
  });

  it('places entries that no list has beside the listed ones, and keeps their start', () => {
    known.set(2, facts(2, { episodes: 2 }));
    listed[1] = 'tv:10';
    const links = create();
    links.pick(2, 'tv:10');
    const place = { site: 'tvdb', show: 5, season: 1, spans: [{ entry: [1, 2], season: [[1, 2]] }] };
    const ids = { listByShow: () => [{ id: 1, places: [place as never] }] };
    const divide = (episodes: ReturnType<typeof weekly>) =>
      [...new AnimeSeries(ids, links, factsStore).place('tvdb', { tvdb: 5, tmdb: 10 }, episodes).owners.values()]
        .map(({ id, first }) => `${id}:${first}`);
    const aired = [...weekly(1, 2, '2026-01-04'), ...weekly(2, 3, '2026-04-05')];
    expect(divide(aired)).toEqual(['1:1', '1:2', '2:1', '2:2']);
    // A day that is corrected later moves nothing
    expect(divide(aired.map((ep) => ({ ...ep, airDate: '2030-01-01' })))).toEqual(['1:1', '1:2', '2:1', '2:2']);
    // An admin says that the first one is another series
    links.pick(1, 'tv:77');
    expect(divide(aired)).toEqual(['2:1', '2:2']);
  });
});
