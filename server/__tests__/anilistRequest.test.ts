import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AniListClient } from '../services/anilistClient.js';
import { endAniListBreak, fetchAniList } from '../services/anilistRequest.js';

const ok = (data: unknown = {}) => Response.json({ data });
const busy = (seconds?: number) =>
  new Response('{}', { status: 429, headers: seconds ? { 'retry-after': `${seconds}` } : {} });
const read = { query: 'query { Viewer { id } }', timeoutMs: 1000 };
const save = { query: 'mutation { Save }', timeoutMs: 1000, isPatient: true };

describe('fetchAniList', () => {
  const answer = vi.fn<(...args: unknown[]) => Promise<Response>>();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', answer);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    answer.mockReset().mockImplementation(async () => ok());
    endAniListBreak();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    endAniListBreak();
  });

  it('leaves AniList alone for as long as it asks, and saves right after that', async () => {
    answer.mockResolvedValueOnce(busy(30));
    await expect(fetchAniList(read)).rejects.toMatchObject({ status: 429 });
    await expect(fetchAniList(read)).rejects.toMatchObject({ status: 429 });
    const saved = fetchAniList(save);
    await vi.advanceTimersByTimeAsync(29_000);
    expect(answer).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1500);
    expect((await saved).ok).toBe(true);
    expect(answer).toHaveBeenCalledTimes(2);
  });

  it('gives up on a save when AniList stays busy', async () => {
    answer.mockImplementation(async () => busy());
    const saved = expect(fetchAniList(save)).rejects.toMatchObject({ status: 429 });
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    await saved;
    expect(answer).toHaveBeenCalledTimes(4);
  });

  it('asks a second time after a short failure, but never saves twice', async () => {
    answer.mockRejectedValueOnce(new TypeError('fetch failed'));
    const again = fetchAniList(read);
    await vi.advanceTimersByTimeAsync(1000);
    expect((await again).ok).toBe(true);
    answer.mockRejectedValueOnce(new TypeError('fetch failed'));
    await expect(fetchAniList(save)).rejects.toThrow('AniList does not answer');
    expect(answer).toHaveBeenCalledTimes(3);
  });

  it('asks only two things at once', async () => {
    const open: (() => void)[] = [];
    answer.mockImplementation(() => new Promise((done) => open.push(() => done(ok()))));
    const all = Promise.all(Array.from({ length: 5 }, () => fetchAniList(read)));
    await vi.advanceTimersByTimeAsync(0);
    expect(answer).toHaveBeenCalledTimes(2);
    while (open.length > 0) {
      open.shift()!();
      await vi.advanceTimersByTimeAsync(0);
    }
    expect(await all).toHaveLength(5);
  });

  it('keeps what is still in line back when a break starts', async () => {
    answer.mockImplementation(async () => busy(30));
    const all = Promise.allSettled(Array.from({ length: 6 }, () => fetchAniList(read)));
    await vi.advanceTimersByTimeAsync(1000);
    expect((await all).every(({ status }) => status === 'rejected')).toBe(true);
    expect(answer).toHaveBeenCalledTimes(2);
  });

  it('stops looking around before the limit, so that saving still works', async () => {
    const browse = { ...read, isBrowsing: true };
    for (let i = 0; i < 20; i++) await fetchAniList(browse);
    await expect(fetchAniList(browse)).rejects.toMatchObject({ status: 429 });
    expect(answer).toHaveBeenCalledTimes(20);
    expect((await fetchAniList(save)).ok).toBe(true);
    expect((await fetchAniList(read)).ok).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect((await fetchAniList(browse)).ok).toBe(true);
  });

  it('saves before everything that only wants to read', async () => {
    const open: (() => void)[] = [];
    const order: string[] = [];
    answer.mockImplementation((_url, init) => {
      order.push((JSON.parse((init as { body: string }).body) as { query: string }).query);
      return new Promise((done) => open.push(() => done(ok())));
    });
    const all = [read, read, read, save].map((request) => fetchAniList(request));
    await vi.advanceTimersByTimeAsync(0);
    while (open.length > 0) {
      open.shift()!();
      await vi.advanceTimersByTimeAsync(0);
    }
    await Promise.all(all);
    expect(order).toEqual([read.query, read.query, save.query, read.query]);
  });

  it('needs one question to rate a title that is open', async () => {
    const media = { id: 7, episodes: 12, title: { romaji: 'Paper Fox' }, format: 'TV' };
    answer.mockImplementation(async (_url, init) => {
      const { query, variables } = JSON.parse((init as { body: string }).body);
      if (!query.includes('SaveMediaListEntry')) return ok({ Media: media });
      const saved = { ...variables, updatedAt: 0, media: { ...media, relations: { edges: [] } } };
      return ok({ SaveMediaListEntry: saved });
    });
    const client = new AniListClient();
    await client.getEntryState('t', 7);
    const rating = { status: 'COMPLETED' as const, progress: 12, repeat: 0, score: 8 };
    const { listed } = await client.saveEdit('t', 7, rating);
    expect(answer).toHaveBeenCalledTimes(2);
    // Goes into the copy of the list, so that is not read again
    expect(listed).toMatchObject({ id: 7, status: 'COMPLETED', names: ['paper fox'] });
  });
});
