import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnimeFollower } from '../services/animeFollower.js';
import { placeSeries } from '../services/animePlaces.js';
import { LibraryImporter } from '../services/downloads/libraryImporter.js';
import { UpcomingDownloads } from '../services/downloads/upcomingDownloads.js';

const PAST = '2020-01-01T00:00:00Z';
const LATER = '2099-01-01T00:00:00Z';

/** A show with a season that is done, one that runs, and one without episodes. In all of them entry 9 has season 2. */
function createHost() {
  const series = {
    id: 7, tvdbId: 5, tmdbId: 50, monitored: false, monitorNewItems: 'none', status: 'continuing',
    seasons: [1, 2, 3].map((seasonNumber) => ({ seasonNumber, monitored: false })),
  };
  const movie = { id: 3, tmdbId: 30, monitored: false, hasFile: false };
  const episode = (id: number, seasonNumber: number, episodeNumber: number, airDateUtc: string) => ({
    id, seasonNumber, episodeNumber, airDateUtc, hasFile: false, episodeFileId: 0, monitored: false,
  });
  const episodes = [episode(11, 1, 1, PAST), episode(21, 2, 1, PAST), episode(22, 2, 2, LATER)];
  const saveSeries = (next: typeof series) => {
    for (const { seasonNumber, monitored } of next.seasons) {
      if (series.seasons.find((s) => s.seasonNumber === seasonNumber)!.monitored === monitored) continue;
      episodes.filter((ep) => ep.seasonNumber === seasonNumber).forEach((ep) => (ep.monitored = monitored));
    }
    Object.assign(series, structuredClone(next));
  };
  const request = async (_source: string, url: string, opts?: { method?: string; body?: unknown }) => {
    const isPut = opts?.method === 'PUT';
    if (url === 'episode/monitor') {
      const { episodeIds, monitored } = opts!.body as { episodeIds: number[]; monitored: boolean };
      episodes.filter(({ id }) => episodeIds.includes(id)).forEach((ep) => (ep.monitored = monitored));
    } else if (url === 'series/7') {
      if (isPut) saveSeries(opts!.body as typeof series);
      return structuredClone(series);
    } else if (url === 'movie/3') {
      if (isPut) Object.assign(movie, opts!.body);
      return { ...movie };
    }
    return structuredClone(url.startsWith('movie') ? [movie] : [series]);
  };
  const titles = {
    sources: ['sonarr', 'radarr'] as const, request, getEpisodes: async () => structuredClone(episodes),
    findExisting: vi.fn(async (source: string) => (source === 'sonarr' ? series : movie)),
    findOrAddSeries: vi.fn(async () => 7), addMovie: vi.fn(async () => 3),
  };
  const waiting = () => episodes.filter((ep) => ep.monitored).map(({ id }) => id);
  return { series, movie, episodes, titles, waiting };
}

describe('UpcomingDownloads', () => {
  let dir: string;
  let host: ReturnType<typeof createHost>;
  let upcoming: UpcomingDownloads;
  let follower: AnimeFollower;
  let hasEntries: boolean;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'upcoming-'));
    host = createHost();
    hasEntries = false;
    follower = new AnimeFollower(dir, {
      titles: host.titles as never,
      ids: { load: async () => {} },
      facts: { refresh: async () => {}, get: () => ({ status: 'NOT_YET_RELEASED' }) as never },
      series: {
        place: (site, ids, episodes) =>
          placeSeries({ site, id: ids.tvdb! }, episodes, hasEntries
            ? [{ id: 9, places: [{ site, show: 5, season: 2, spans: [{ entry: [1, null], season: [[1, null]] }] }] }]
            : []),
      },
    });
    const importer = new LibraryImporter(host.titles as never, {} as never, follower);
    upcoming = new UpcomingDownloads({ titles: host.titles as never, importer, follower });
  });
  afterEach(() => {
    vi.useRealTimers();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('turns a movie on and off', async () => {
    const movie = { tmdbId: 30, format: 'movie', title: 'Paper Fox' };
    await upcoming.change(movie, true);
    expect([host.movie.monitored, await upcoming.list()]).toEqual([true, ['tmdb-movie-30']]);
    await upcoming.change(movie, false);
    expect([host.movie.monitored, await upcoming.list()]).toEqual([false, []]);
  });

  it('waits for what is still to come of a show, and stops without touching what is older', async () => {
    const show = { tmdbId: 50, format: 'tv', title: 'Paper Fox' };
    await upcoming.change(show, true);
    expect(host.series).toMatchObject({ monitored: true, monitorNewItems: 'all' });
    expect([host.waiting(), await upcoming.list()]).toEqual([[22], ['tmdb-tv-50']]);

    // Somebody told Sonarr to look for these older ones
    host.episodes[0].monitored = true;
    host.episodes[1].monitored = true;
    host.series.seasons[0].monitored = true;
    host.series.seasons[2].monitored = true;
    await upcoming.change(show, false);
    expect(host.waiting()).toEqual([11, 21]);
    expect(host.series.seasons.map((s) => s.monitored)).toEqual([true, false, false]);
    expect(await upcoming.list()).toEqual([]);
  });

  it('follows one AniList entry only', async () => {
    hasEntries = true;
    const card = { tmdbId: 50, entryId: 9, format: 'anime-series', title: 'Paper Fox' };
    await upcoming.change(card, true);
    expect(host.waiting()).toEqual([22]);
    expect(host.series).toMatchObject({ monitored: true, monitorNewItems: 'none' });
    expect(host.series.seasons.some((s) => s.monitored)).toBe(false);
    expect((await upcoming.list()).sort()).toEqual(['al-9', 'tmdb-tv-50']);
    await upcoming.change(card, false);
    expect([host.waiting(), await upcoming.list()]).toEqual([[], []]);
  });

  it('keeps an entry for months while nobody listed its episodes, and takes them then', async () => {
    const card = { tmdbId: 50, entryId: 9, format: 'anime-series', title: 'Paper Fox' };
    await upcoming.change(card, true);
    expect([host.waiting(), host.series.monitored, await upcoming.list()]).toEqual([[], true, ['al-9']]);
    vi.useFakeTimers({ now: Date.now() + 90 * 86_400_000, toFake: ['Date'] });
    await follower.check();
    expect(follower.listFollowed()).toEqual([9]);
    hasEntries = true;
    host.episodes.push({ ...host.episodes[2], id: 23, episodeNumber: 3, monitored: false });
    await follower.check();
    expect(host.waiting()).toEqual([22, 23]);
  });

  it('adds nothing only to turn it off', async () => {
    host.titles.findExisting.mockResolvedValue(undefined as never);
    await upcoming.change({ tmdbId: 50, format: 'tv', title: 'Paper Fox' }, false);
    await upcoming.change({ tmdbId: 30, format: 'movie', title: 'Paper Fox' }, false);
    expect(host.titles.findOrAddSeries).not.toHaveBeenCalled();
    expect(host.titles.addMovie).not.toHaveBeenCalled();
  });
});
