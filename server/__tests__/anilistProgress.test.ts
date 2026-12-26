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

  it('keeps paused and dropped, raising progress only', () => {
    for (const status of ['PAUSED', 'DROPPED'] as const) {
      expect(planAniListUpdate(entry(status, 5), series(3))).toBeNull();
      expect(planAniListUpdate(entry(status, 5), series(5))).toBeNull();
      expect(planAniListUpdate(entry(status, 5), series(6))).toEqual({ progress: 6 });
      expect(planAniListUpdate(entry(status, 11), series(12))).toEqual({ progress: 12 });
    }
  });

  it('finishes and counts a rewatch', () => {
    expect(planAniListUpdate(entry('REPEATING', 5), series(5))).toBeNull();
    expect(planAniListUpdate(entry('REPEATING', 5), series(6))).toEqual({ progress: 6 });
    expect(planAniListUpdate({ ...entry('REPEATING', 11), repeat: 2 }, series(12))).toEqual({
      progress: 12,
      status: 'COMPLETED',
      repeat: 3,
    });
  });

  it('opens a completed entry only for a rewatch', () => {
    const again = (episode: number) => ({ ...series(episode), isRewatch: true });
    expect(planAniListUpdate(entry('COMPLETED', 12), again(0))).toEqual({
      progress: 0,
      status: 'REPEATING',
    });
    expect(planAniListUpdate(entry('COMPLETED', 12), again(2))).toEqual({
      progress: 2,
      status: 'REPEATING',
    });
    expect(planAniListUpdate(entry('CURRENT', 5), again(0))).toBeNull();
    expect(planAniListUpdate(entry('DROPPED', 5), again(2))).toBeNull();
  });

  it('ignores episode numbers AniList cannot hold', () => {
    expect(planAniListUpdate(null, series(13))).toBeNull();
    expect(planAniListUpdate(entry('CURRENT', 2), series(0))).toBeNull();
    expect(planAniListUpdate(entry('CURRENT', 2), series(Number.NaN))).toBeNull();
  });
});

describe('AniListClient.saveWatched', () => {
  const media = {
    id: 9756,
    format: 'TV',
    episodes: 12,
    seasonYear: 2011,
    startDate: { year: 2011 },
    title: { romaji: 'Madoka', english: null, native: null },
    synonyms: [],
    coverImage: null,
  };
  const saved = { ...media, relations: { edges: [] } };
  const state = (mediaListEntry: AniListEntry | null) => ({
    data: { Media: { ...media, mediaListEntry } },
  });

  function mockAniList(answer: (query: string, variables: Record<string, unknown>) => unknown) {
    const writes: Record<string, unknown>[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        const body = JSON.parse(init.body) as { query: string; variables: Record<string, unknown> };
        if (body.query.includes('SaveMediaListEntry')) writes.push(body.variables);
        const next = answer(body.query, body.variables);
        if (next instanceof Error) throw next;
        return new Response(JSON.stringify(next));
      })
    );
    return writes;
  }

  afterEach(() => vi.unstubAllGlobals());

  it('leaves a completed entry untouched', async () => {
    const writes = mockAniList(() => state(entry('COMPLETED', 12)));
    const result = await new AniListClient().saveWatched('t', 9756, { episode: 2, isMovie: false });
    expect(result).toMatchObject({ changed: false, status: 'COMPLETED', progress: 12 });
    expect(writes).toEqual([]);
  });

  it('writes nothing when the entry cannot be read', async () => {
    const writes = mockAniList(() => new Error('offline'));
    await expect(
      new AniListClient().saveWatched('t', 9756, { episode: 2, isMovie: false })
    ).rejects.toThrow();
    expect(writes).toEqual([]);
  });

  it('sends only the fields that move forward', async () => {
    const writes = mockAniList((query) =>
      query.includes('SaveMediaListEntry')
        ? { data: { SaveMediaListEntry: { status: 'CURRENT', progress: 5, media: saved } } }
        : state(entry('CURRENT', 4))
    );
    const result = await new AniListClient().saveWatched('t', 9756, { episode: 5, isMovie: false });
    expect(writes).toEqual([{ mediaId: 9756, progress: 5 }]);
    expect(result).toMatchObject({ changed: true, progress: 5, status: 'CURRENT' });
  });
});
