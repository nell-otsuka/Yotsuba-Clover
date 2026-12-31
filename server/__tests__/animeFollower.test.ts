import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnimeFollower } from '../services/animeFollower.js';
import { placeSeries } from '../services/animePlaces.js';

interface Episode {
  id: number;
  seasonNumber: number;
  episodeNumber: number;
  airDateUtc: string;
  hasFile: boolean;
  episodeFileId: number;
  monitored: boolean;
}

const LATER = '2099-01-01T00:00:00Z';

/** Sonarr with one series: episodes 1 to 2 are entry 1, from 3 on it is entry 2. */
function createSonarr() {
  const state = {
    series: [{ id: 7, tvdbId: 5, monitored: false, seasons: [{ seasonNumber: 1, monitored: false }] }],
    episodes: [] as Episode[],
    fails: false,
  };
  const add = (n: number, airDateUtc = LATER) =>
    state.episodes.push({
      id: 100 + n, seasonNumber: 1, episodeNumber: n, airDateUtc, hasFile: false, episodeFileId: 0, monitored: false,
    });
  const request = vi.fn(async (_source: string, url: string, opts?: { method?: string; body?: unknown }) => {
    if (opts?.method === 'PUT' && state.fails) throw new Error('Sonarr does not answer');
    if (url === 'episode/monitor') {
      const { episodeIds, monitored } = opts!.body as { episodeIds: number[]; monitored: boolean };
      state.episodes.filter((ep) => episodeIds.includes(ep.id)).forEach((ep) => (ep.monitored = monitored));
    }
    if (url === 'series/7' && opts?.method === 'PUT') {
      const next = structuredClone(opts.body) as (typeof state.series)[0];
      // Sonarr changes the episodes together with their season
      for (const { seasonNumber, monitored } of next.seasons) {
        if (state.series[0].seasons.find((s) => s.seasonNumber === seasonNumber)?.monitored === monitored) continue;
        state.episodes.filter((ep) => ep.seasonNumber === seasonNumber).forEach((ep) => (ep.monitored = monitored));
      }
      Object.assign(state.series[0], next);
    }
    return structuredClone(url === 'series/7' ? state.series[0] : state.series);
  });
  const watched = () => state.episodes.filter((ep) => ep.monitored).map((ep) => ep.episodeNumber);
  return { state, add, watched, titles: { request, sources: ['sonarr'], getEpisodes: async () => structuredClone(state.episodes) } };
}

describe('AnimeFollower', () => {
  let dir: string;
  let sonarr: ReturnType<typeof createSonarr>;
  let status: Record<number, string>;
  const create = () =>
    new AnimeFollower(dir, {
      titles: sonarr.titles as never,
      ids: { load: async () => {} },
      facts: { refresh: async () => {}, get: (id) => ({ status: status[id], format: 'TV' }) as never },
      series: {
        listIds: () => [1, 2, 3],
        place: (site, ids, episodes) =>
          placeSeries({ site, id: ids.tvdb! }, episodes, [
            { id: 1, places: [{ site, show: 5, season: 1, spans: [{ entry: [1, 2], season: [[1, 2]] }] }] },
            { id: 2, places: [{ site, show: 5, season: 1, spans: [{ entry: [1, null], season: [[3, null]] }] }] },
          ]),
      },
    });

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'follow-'));
    sonarr = createSonarr();
    status = { 1: 'FINISHED', 2: 'RELEASING' };
    sonarr.add(1, '2020-01-01T00:00:00Z');
    sonarr.add(2, '2020-01-08T00:00:00Z');
  });
  afterEach(() => {
    vi.useRealTimers();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('follows only the entry that was downloaded, and never the season', async () => {
    sonarr.add(3);
    sonarr.add(4);
    expect(await create().follow(7, 1, [1, 2])).toEqual({ entries: [], episodeIds: [] });
    expect(sonarr.watched()).toEqual([]);
    expect(await create().follow(7, 1, [3])).toEqual({ entries: [2], episodeIds: [103, 104] });
    expect(sonarr.watched()).toEqual([3, 4]);
    expect(sonarr.state.series[0]).toMatchObject({ monitored: true, seasons: [{ monitored: false }] });
  });

  it('says which entries it follows, and which ones Sonarr waits for', async () => {
    sonarr.add(3);
    const follower = create();
    const series = { id: 7, tvdbId: 5 };
    expect([follower.listFollowed(), await follower.listWaiting(series)]).toEqual([[], { isWaiting: false, entries: [] }]);
    sonarr.state.episodes[0].monitored = true;
    sonarr.state.episodes[2].monitored = true;
    expect(await follower.listWaiting(series)).toEqual({ isWaiting: true, entries: [2] });
    await follower.follow(7, 1, [3]);
    expect(follower.listFollowed()).toEqual([2]);
  });

  it('takes episodes that are listed later, also after a restart', async () => {
    sonarr.add(3, '2020-02-01T00:00:00Z');
    expect(await create().follow(7, 1, null)).toEqual({ entries: [2], episodeIds: [] });
    sonarr.add(4);
    await create().check();
    expect(sonarr.watched()).toEqual([4]);
  });

  it('takes what is out today at once, and what is listed only after it came out', async () => {
    const hoursAgo = (hours: number) => new Date(Date.now() - hours * 60 * 60_000).toISOString();
    const searched = () => sonarr.titles.request.mock.calls.flatMap(([, url, opts]) =>
      url === 'command' ? [opts!.body] : []);
    sonarr.add(3, hoursAgo(24 * 30));
    sonarr.add(4, hoursAgo(3));
    await create().want(7, 2);
    expect(sonarr.watched()).toEqual([4]);
    expect(searched()).toEqual([{ name: 'EpisodeSearch', episodeIds: [104] }]);
    sonarr.add(5, hoursAgo(2));
    await create().check();
    expect(sonarr.watched()).toEqual([4, 5]);
    expect(searched()).toHaveLength(2);
    // Only once
    await create().check();
    expect(searched()).toHaveLength(2);
    await create().stopWaiting(7, 2);
    expect(sonarr.watched()).toEqual([]);
  });

  it('leaves an episode off that somebody turned off, and tries again what failed', async () => {
    sonarr.add(3);
    const follower = create();
    await follower.follow(7, 1, [3]);
    sonarr.state.episodes[2].monitored = false;
    sonarr.add(4);
    sonarr.state.fails = true;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await follower.check();
    expect(sonarr.watched()).toEqual([]);
    sonarr.state.fails = false;
    await follower.check();
    expect(sonarr.watched()).toEqual([4]);
  });

  it('stops after a cancel, and when nothing of the entry is left', async () => {
    sonarr.add(3);
    const follower = create();
    await follower.follow(7, 1, [3]);
    await follower.unfollow(7, [2]);
    sonarr.add(4);
    await follower.check();
    expect(sonarr.watched()).toEqual([3]);

    await follower.follow(7, 1, [3]);
    sonarr.state.episodes.forEach((ep) => (ep.monitored = false));
    vi.useFakeTimers({ now: Date.now() + 8 * 24 * 60 * 60_000 });
    await follower.check();
    sonarr.add(5);
    await follower.check();
    expect(sonarr.watched()).toEqual([]);
  });

  it('leaves other series and whole seasons to the season', async () => {
    sonarr.state.series[0].tvdbId = 6;
    expect(await create().follow(7, 1, null)).toBeNull();
    sonarr.state.series[0] = { id: 7, tvdbId: 5, monitored: true, seasons: [{ seasonNumber: 1, monitored: true }] };
    expect(await create().follow(7, 1, null)).toBeNull();
  });

  it('has announced seasons on where Sonarr takes them, until they are turned off', async () => {
    status = { 1: 'FINISHED', 2: 'NOT_YET_RELEASED', 3: 'NOT_YET_RELEASED' };
    sonarr.add(3);
    const [series] = sonarr.state.series as ((typeof sonarr.state.series)[0] & { monitorNewItems?: string })[];
    series.monitored = true;
    await create().check();
    expect(create().listFollowed()).toEqual([]);

    series.monitorNewItems = 'all';
    // Entry 2 has an episode, which is off
    await create().check();
    expect([create().listFollowed(), sonarr.watched()]).toEqual([[3], []]);

    sonarr.state.episodes.push({ ...sonarr.state.episodes[0], id: 200, seasonNumber: 2, episodeNumber: 21, airDateUtc: '', monitored: true });
    const follower = create();
    await follower.stopWaiting(7, 3);
    await follower.check();
    expect([follower.listFollowed(), sonarr.watched(), series.monitorNewItems]).toEqual([[], [], 'none']);
  });

  describe('with a season that is followed whole', () => {
    beforeEach(() => {
      sonarr.add(3);
      sonarr.add(4);
      sonarr.state.series[0] = { id: 7, tvdbId: 5, monitored: true, seasons: [{ seasonNumber: 1, monitored: true }] };
      // The first was turned off by hand, the second still has no file
      sonarr.state.episodes.forEach((ep) => (ep.monitored = ep.episodeNumber !== 1));
    });

    it('goes on by episode and waits for the same ones', async () => {
      const follower = create();
      await follower.leaveSeasons();
      expect(sonarr.watched()).toEqual([2, 3, 4]);
      expect(sonarr.state.series[0]).toMatchObject({ monitored: true, seasons: [{ monitored: false }] });
      sonarr.add(5);
      await create().check();
      expect(sonarr.watched()).toEqual([2, 3, 4, 5]);
    });

    it('is left alone when an episode belongs to no entry, or the series is no anime', async () => {
      sonarr.state.episodes.push({ ...sonarr.state.episodes[0], id: 200, episodeNumber: 0 });
      await create().leaveSeasons();
      expect(sonarr.state.series[0].seasons).toEqual([{ seasonNumber: 1, monitored: true }]);
      sonarr.state.series[0].tvdbId = 6;
      await create().leaveSeasons();
      expect(sonarr.state.series[0].seasons).toEqual([{ seasonNumber: 1, monitored: true }]);
    });
  });
});
