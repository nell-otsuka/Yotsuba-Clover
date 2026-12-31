import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnimeLinks } from '../services/animeLinks.js';
import { AnimeSeries } from '../services/animeSeries.js';
import { countOn, findStart, findStartByDay, goOn } from '../services/animeStart.js';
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

describe('findStart', () => {
  const day = '2026-12-31';
  const special = (number: number, airDate = day) => ({ season: 0, number, airDate });
  const entry = (format: string, episodes?: number) => ({ startDate: day, format, episodes });

  it('takes the special of that day, for a special before a season that begins around it', () => {
    const all = [...weekly(1, 3, '2027-01-03'), special(41, '2024-08-17'), special(43), special(42)];
    expect(findStart(all, entry('SPECIAL', 2))).toMatchObject({ season: 0, number: 42 });
    expect(findStart(all, entry('ONA', 2))).toMatchObject({ season: 1, number: 1 });
    expect(findStart(all.slice(3), entry('ONA', 2))).toMatchObject({ season: 0, number: 42 });
  });

  it('does not guess between more specials than it has, and a season is no special', () => {
    expect(findStart([special(42), special(43)], entry('SPECIAL', 1))).toBeUndefined();
    expect(findStart([special(42)], entry('TV', 12))).toBeUndefined();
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

  it('never goes on from the specials into a season', () => {
    const all = [{ season: 0, number: 42 }, ...episodes];
    const read = (total?: number) => countOn(show, { season: 0, number: 42 }, all, total).map((p) => [p.season, p.spans]);
    expect(read(2)).toEqual([[0, [{ entry: [1, 2], season: [[42, 43]] }]]]);
    expect(read()).toEqual([[0, [{ entry: [1, 1], season: [[42, 42]] }]]]);
  });

  it('stays open while nobody knows how many there will be', () => {
    expect(countOn(show, { season: 2, number: 1 }, episodes)[0].spans).toEqual([
      { entry: [1, null], season: [[1, null]] },
    ]);
  });
});

describe('goOn', () => {
  const show = { site: 'tvdb', id: 5 } as const;
  const entry = (id: number, season: number, from: number, to: number) => ({
    id, places: [{ site: 'tvdb', show: 5, season, spans: [{ entry: [1, to - from + 1], season: [[from, to]] }] }] as never,
  });
  const read = (status: string, episodes: ReturnType<typeof weekly>, isFull = true, total?: number) =>
    goOn(show, [entry(1, 1, 1, 2), entry(2, 1, 3, 4)], episodes, () => ({ status, episodes: total }), isFull)
      .flatMap(({ id, places }) => places.map((p) => [id, p.season, p.spans]));
  const year = [...weekly(1, 5, '2026-11-28'), ...weekly(2, 3, '2027-01-02')];

  it('lets only the last entry go on while it airs, also into the season right after', () => {
    const first = [1, 1, [{ entry: [1, 2], season: [[1, 2]] }]];
    expect(read('RELEASING', year)).toEqual([
      first,
      [2, 1, [{ entry: [1, 3], season: [[3, 5]] }]],
      [2, 2, [{ entry: [4, null], season: [[1, null]] }]],
    ]);
    expect(read('RELEASING', year, true, 4).at(-1)).toEqual([2, 2, [{ entry: [4, 4], season: [[1, 1]] }]]);
    // Installed files do not say how many come before the next season
    expect(read('RELEASING', year, false)).toEqual([first, [2, 1, [{ entry: [1, null], season: [[3, null]] }]]]);
    expect(read('FINISHED', year)).toEqual([first, [2, 1, [{ entry: [1, 2], season: [[3, 4]] }]]]);
  });

  it('goes on from a season without an end, with the number it is at', () => {
    const open = { id: 3, places: [{ site: 'tvdb', show: 5, season: 1, spans: [{ entry: [11, null], season: [[1, null]] }] }] as never };
    const [{ places }] = goOn(show, [open], year, () => ({ status: 'RELEASING' }), true);
    expect(places.map(({ season, spans }) => [season, spans])).toEqual([
      [1, [{ entry: [11, 15], season: [[1, 5]] }]],
      [2, [{ entry: [16, null], season: [[1, null]] }]],
    ]);
  });

  it('does not take a season after a longer break', () => {
    const later = [...weekly(1, 5, '2026-01-04'), ...weekly(2, 3, '2026-07-05')];
    expect(read('RELEASING', later).map(([, season]) => season)).toEqual([1, 1]);
  });
});

describe('AnimeLinks', () => {
  let dir: string;
  const known = new Map<number, AnimeFacts>();
  const listed: Record<number, string> = {};
  const shows: Record<number, number> = {};
  const findTmdbId = vi.fn(async (id: number) => (id === 5 ? 10 : undefined));
  const search = vi.fn();
  const getMediaDetail = vi.fn();
  const refresh = vi.fn(async () => {});
  const factsStore = { get: (id: number) => known.get(id), refresh };
  const create = () =>
    new AnimeLinks(dir, {
      ids: { load: async () => {}, findTitle: (id) => listed[id], findShow: (id) => shows[id] },
      facts: factsStore,
      seerr: { isOn: true, search, getMediaDetail } as never,
      findTmdbId,
    });

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'links-'));
    known.clear();
    for (const id of Object.keys(listed)) delete listed[Number(id)];
    for (const id of Object.keys(shows)) delete shows[Number(id)];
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

  it('takes an announced season to the series before it, until its episodes are listed', async () => {
    listed[1] = 'tv:10';
    listed[2] = 'movie:20';
    known.set(2, facts(2, { format: 'MOVIE', relations: [{ id: 1, type: 'PREQUEL' }] }));
    const next = { status: 'NOT_YET_RELEASED', startDate: '2027', relations: [{ id: 2, type: 'PREQUEL' }] };
    known.set(3, facts(3, next));
    known.set(4, facts(4, { ...next, status: 'RELEASING', startDate: '2020' }));
    search.mockResolvedValue({ items: [] });
    getMediaDetail.mockResolvedValue({ episodes: weekly(1, 12, '2025-01-05') });
    const links = create();
    expect(await links.find(3)).toEqual({ key: 'tv:10', source: 'prequel' });
    expect(await links.find(4)).toBeNull();

    vi.useFakeTimers({ now: Date.now() + 25 * 60 * 60_000, toFake: ['Date'] });
    known.set(3, facts(3, { ...next, startDate: '2027-01-03' }));
    getMediaDetail.mockResolvedValue({ episodes: [...weekly(1, 12, '2025-01-05'), ...weekly(2, 12, '2027-01-03')] });
    expect(await links.find(3)).toEqual({ key: 'tv:10', source: 'sequel' });
    vi.useRealTimers();
  });

  it('keeps the series of a special on the day it comes out, also when it is first seen then', async () => {
    listed[1] = 'tv:10';
    const today = new Date().toISOString().slice(0, 10);
    const special = { format: 'SPECIAL', startDate: today, relations: [{ id: 1, type: 'PARENT' }] };
    known.set(2, facts(2, { ...special, status: 'NOT_YET_RELEASED' }));
    known.set(3, facts(3, { ...special, status: 'FINISHED' }));
    const links = create();
    expect(await links.find(2)).toEqual({ key: 'tv:10', source: 'prequel' });
    expect(await links.find(3)).toEqual({ key: 'tv:10', source: 'prequel' });
    // Nobody listed it for months
    vi.useFakeTimers({ now: Date.now() + 90 * 24 * 60 * 60_000, toFake: ['Date'] });
    expect(await links.find(3)).toEqual({ key: 'tv:10', source: 'prequel' });
    vi.useRealTimers();
  });

  it('looks for a new one again after an hour', async () => {
    known.set(7, facts(7, { startDate: new Date().toISOString().slice(0, 10) }));
    const links = create();
    expect(await links.find(7)).toBeNull();
    vi.useFakeTimers({ now: Date.now() + 61 * 60_000, toFake: ['Date'] });
    await links.find(7);
    vi.useRealTimers();
    expect(search).toHaveBeenCalledTimes(2);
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

  it('takes the series that the list only has on TheTVDB, with the episodes it has there', async () => {
    shows[8] = 5;
    known.set(8, facts(8, { startDate: '2020-01-01' }));
    const links = create();
    expect(await links.find(8)).toEqual({ key: 'tv:10', source: 'show' });
    const place = { site: 'tvdb', show: 5, season: 1, spans: [{ entry: [1, 2], season: [[1, 2]] }] };
    const ids = { listByShow: (site: string) => (site === 'tvdb' ? [{ id: 8, places: [place as never] }] : []) };
    const { owners } = new AnimeSeries(ids, links, factsStore).place('tvdb', { tvdb: 5, tmdb: 10 }, weekly(1, 2, '2026-01-04'));
    expect([...owners.values()].map(({ id, first }) => `${id}:${first}`)).toEqual(['8:1', '8:2']);
  });

  it('finds an entry by its day when the list only has it on TMDB', () => {
    listed[2] = 'tv:10';
    known.set(2, facts(2, { episodes: 3 }));
    const onTmdb = { id: 2, places: [{ site: 'tmdb', show: 10, season: 2, spans: [{ entry: [1, 3], season: [[1, 3]] }] }] as never };
    const ids = { listByShow: (site: string) => (site === 'tmdb' ? [onTmdb] : []) };
    const series = new AnimeSeries(ids, create(), factsStore);
    const { owners } = series.place('tvdb', { tvdb: 5, tmdb: 10 }, weekly(4, 3, '2026-04-05'), true);
    expect([...owners.values()].map(({ id, first }) => `${id}:${first}`)).toEqual(['2:1', '2:2', '2:3']);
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

  it('finds a season by its day when the list has a number that the site does not', () => {
    known.set(2, facts(2, { startDate: '2026-04-05', episodes: 3 }));
    const place = (id: number, season: number) => ({
      id, places: [{ site: 'tvdb', show: 5, season, spans: [{ entry: [1, 3], season: [[1, 3]] }] }] as never,
    });
    const ids = { listByShow: () => [place(1, 1), place(2, 4)] };
    const series = new AnimeSeries(ids, create(), factsStore);
    const divide = (episodes: ReturnType<typeof weekly>, isFull = true) =>
      [...series.place('tvdb', { tvdb: 5 }, episodes, isFull).owners]
        .map(([ep, { id, first }]) => `S${ep.season}E${ep.number} ${id}:${first}`);
    const first = weekly(1, 3, '2026-01-04');
    // Installed files alone say nothing, until the full list did
    expect(divide(weekly(1, 1, '2026-04-05', 4), false)).toEqual([]);
    expect(divide([...first, ...weekly(1, 3, '2026-04-05', 4)]).slice(3)).toEqual(['S1E4 2:1', 'S1E5 2:2', 'S1E6 2:3']);
    expect(divide([...first, ...weekly(4, 3, '2026-05-05')]).slice(3)).toEqual(['S4E1 2:1', 'S4E2 2:2', 'S4E3 2:3']);
    expect(divide(first)).toHaveLength(3);
    expect(divide(weekly(1, 1, '2026-04-05', 4), false)).toEqual(['S1E4 2:1']);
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
