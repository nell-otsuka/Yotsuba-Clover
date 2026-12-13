import { afterEach, describe, expect, it, vi } from 'vitest';
import { AniListClient } from '../services/anilistClient.js';
import { AniListEntry, AniListStatus, planAniListUpdate } from '../services/anilistProgress.js';

const series = (episode: number) => ({ episode, totalEpisodes: 12, isMovie: false });
const entry = (status: AniListStatus, progress: number): AniListEntry => ({ status, progress });

describe('planAniListUpdate', () => {
  it('creates a missing entry', () => {
    expect(planAniListUpdate(null, series(3))).toEqual({ progress: 3, status: 'CURRENT' });
    expect(planAniListUpdate(null, series(12))).toEqual({ progress: 12, status: 'COMPLETED' });
    expect(planAniListUpdate(null, { episode: 1, isMovie: true })).toEqual({
      progress: 1,
      status: 'COMPLETED',
    });
  });

  it('never changes a completed entry', () => {
    for (const ep of [1, 2, 11, 12]) {
      expect(planAniListUpdate(entry('COMPLETED', 12), series(ep))).toBeNull();
    }
    expect(planAniListUpdate(entry('COMPLETED', 1), { episode: 1, isMovie: true })).toBeNull();
  });

  it('only raises progress while watching', () => {
    expect(planAniListUpdate(entry('CURRENT', 5), series(2))).toBeNull();
    expect(planAniListUpdate(entry('CURRENT', 5), series(5))).toBeNull();
    expect(planAniListUpdate(entry('CURRENT', 5), series(6))).toEqual({ progress: 6 });
    expect(planAniListUpdate(entry('CURRENT', 11), series(12))).toEqual({
      progress: 12,
      status: 'COMPLETED',
    });
  });

  it('moves a planned title to watching without lowering progress', () => {
    expect(planAniListUpdate(entry('PLANNING', 0), series(1))).toEqual({
      progress: 1,
      status: 'CURRENT',
    });
    expect(planAniListUpdate(entry('PLANNING', 4), series(2))).toEqual({
      progress: 4,
      status: 'CURRENT',
    });
  });

  it('keeps paused, dropped and repeating, raising progress only', () => {
    for (const status of ['PAUSED', 'DROPPED', 'REPEATING'] as const) {
      expect(planAniListUpdate(entry(status, 5), series(3))).toBeNull();
      expect(planAniListUpdate(entry(status, 5), series(5))).toBeNull();
      expect(planAniListUpdate(entry(status, 5), series(6))).toEqual({ progress: 6 });
      expect(planAniListUpdate(entry(status, 11), series(12))).toEqual({ progress: 12 });
    }
  });

  it('ignores episode numbers AniList cannot hold', () => {
    expect(planAniListUpdate(null, series(13))).toBeNull();
    expect(planAniListUpdate(entry('CURRENT', 2), series(0))).toBeNull();
    expect(planAniListUpdate(entry('CURRENT', 2), series(Number.NaN))).toBeNull();
  });
});

describe('AniListClient.scrobbleAnime', () => {
  const search = {
    data: { Page: { media: [{ id: 9756, episodes: 12, title: { romaji: 'Madoka' } }] } },
  };

  function mockAniList(responses: unknown[]) {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        calls.push((JSON.parse(init.body) as { query: string }).query);
        const next = responses.shift();
        if (next instanceof Error) throw next;
        return new Response(JSON.stringify(next), { status: 200 });
      }),
    );
    return calls;
  }

  afterEach(() => vi.unstubAllGlobals());

  it('leaves a completed entry untouched', async () => {
    const calls = mockAniList([
      search,
      { data: { Media: { mediaListEntry: entry('COMPLETED', 12) } } },
    ]);
    const result = await new AniListClient().scrobbleAnime('t', {
      title: 'Madoka',
      episodeNumber: 2,
    });
    expect(result).toMatchObject({ changed: false, status: 'COMPLETED', progress: 12 });
    expect(calls.some((q) => q.includes('SaveMediaListEntry'))).toBe(false);
  });

  it('writes nothing when the entry cannot be read', async () => {
    const calls = mockAniList([search, new Error('offline')]);
    await expect(
      new AniListClient().scrobbleAnime('t', { title: 'Madoka', episodeNumber: 2 }),
    ).rejects.toThrow();
    expect(calls.some((q) => q.includes('SaveMediaListEntry'))).toBe(false);
  });

  it('sends only the fields that move forward', async () => {
    let saved: Record<string, unknown> = {};
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        const body = JSON.parse(init.body) as { query: string; variables: Record<string, unknown> };
        if (body.query.includes('Page(')) return new Response(JSON.stringify(search));
        if (body.query.includes('mediaListEntry')) {
          return new Response(
            JSON.stringify({ data: { Media: { mediaListEntry: entry('CURRENT', 4) } } }),
          );
        }
        saved = body.variables;
        return new Response(
          JSON.stringify({ data: { SaveMediaListEntry: { status: 'CURRENT', progress: 5 } } }),
        );
      }),
    );
    const result = await new AniListClient().scrobbleAnime('t', {
      title: 'Madoka',
      episodeNumber: 5,
    });
    expect(saved).toEqual({ mediaId: 9756, progress: 5 });
    expect(result).toMatchObject({ changed: true, progress: 5, status: 'CURRENT' });
  });
});
