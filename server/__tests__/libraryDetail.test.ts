import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadJellyfinItemDetail, loadTmdbMediaDetail } from '../services/libraryDetail.js';
import { TitleFactsStore } from '../store/titleFactsStore.js';
import { answerWith, createClients, createEpisode, series, session } from './helpers/library.js';

const show = (seasons: number) => ({
  id: 50,
  name: 'Harbour Lights',
  firstAirDate: '2020-01-01',
  episodeRunTime: [45],
  seasons: Array.from({ length: seasons }, (_, i) => ({ seasonNumber: i + 1 })),
});
const season = (number: number) => ({
  episodes: [
    { episodeNumber: 1, seasonNumber: number, name: 'First', airDate: '2020-01-01', runtime: 45 },
  ],
});

describe('details of a title', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-detail-'));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('gives the size of a movie and no episodes', async () => {
    const film = {
      Id: 'film',
      Type: 'Movie',
      Name: 'Quiet Bay',
      MediaSources: [{ Id: 'src', Size: 2.5 * 1024 ** 3 }],
    };
    vi.stubGlobal('fetch', vi.fn(answerWith({ '/Items/film': film })));
    expect(await loadJellyfinItemDetail(createClients(), session, 'film')).toMatchObject({
      episodes: [],
      sizeGB: 2.5,
    });
  });

  it('lists every episode of a file that holds several, and leaves movies out of Specials', async () => {
    const episodes = [
      createEpisode(1, 1, 'Pilot', { IndexNumberEnd: 2 }),
      createEpisode(0, 1, 'Harbour Lights: Last Crossing', {
        PremiereDate: '2022-05-10T00:00:00Z',
      }),
    ];
    const movie = {
      mediaType: 'movie',
      title: 'Harbour Lights: Last Crossing',
      releaseDate: '2022-05-10',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(
        answerWith({
          '/Shows/series/Episodes': { Items: episodes },
          '/Items/series': series,
          '/api/v1/search': { results: [movie] },
        })
      )
    );
    const detail = await loadJellyfinItemDetail(createClients(), session, 'series');
    expect(detail.sizeGB).toBe(2);
    expect(
      detail.episodes.map((ep) => [ep.season, ep.number, ep.title, ep.sizeGB, ep.specialKind])
    ).toEqual([
      [1, 1, 'Pilot', 1, undefined],
      [1, 2, 'Episode 2', undefined, undefined],
      [0, 1, 'Harbour Lights: Last Crossing', 1, 'movie'],
    ]);
  });

  it('answers nothing for a title that TMDB does not know', async () => {
    vi.stubGlobal('fetch', vi.fn(answerWith({})));
    expect(await loadTmdbMediaDetail(createClients(), 'u1', 'tv', 50)).toBeNull();
  });

  it('does not bring back facts from before everything was cleared', async () => {
    let seasons = 1;
    let release = () => {};
    let isHeld = false;
    const routes = {
      '/season/1': () => season(1),
      '/season/2': () => season(2),
      '/api/v1/tv/50': async () => {
        const answer = show(seasons);
        if (isHeld) await new Promise<void>((resolve) => (release = resolve));
        return answer;
      },
    };
    vi.stubGlobal('fetch', vi.fn(answerWith(routes)));
    const clients = createClients();
    const facts = new TitleFactsStore(dir, clients.seerr);
    const title = { mediaType: 'tv' as const, tmdbId: 50 };

    isHeld = true;
    const opened = loadTmdbMediaDetail({ ...clients, facts }, 'u1', 'tv', 50);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    const releaseOld = release;
    isHeld = false;
    seasons = 2;
    clients.seerr.forget();
    facts.clear();
    await facts.refresh([title], 1000);
    expect(facts.get(title)?.seasonsCount).toBe(2);

    releaseOld();
    expect((await opened)?.seasonsCount).toBe(1);
    expect(facts.get(title)?.seasonsCount).toBe(2);
    // The old answer is not kept by the client either
    expect((await clients.seerr.getMediaDetail('tv', 50))?.seasonsCount).toBe(2);
  });
});
