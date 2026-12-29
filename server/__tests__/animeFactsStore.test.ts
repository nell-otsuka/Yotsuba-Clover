import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnimeFactsStore } from '../store/animeFactsStore.js';
import { endAniListBreak } from '../services/anilistRequest.js';

const none = { year: null, month: null, day: null };
const node = (id: number, change = {}) => ({
  id, format: 'TV', status: 'FINISHED', episodes: 12, duration: 24, countryOfOrigin: 'JP', averageScore: 81,
  description: 'One<br><br>Two <i>words</i>', genres: ['Drama'],
  title: { romaji: 'Kami no Kitsune', english: 'Paper Fox', native: '紙の狐' },
  startDate: { year: 2026, month: 4, day: 5 }, endDate: none, coverImage: { extraLarge: 'c' }, bannerImage: null,
  studios: { nodes: [{ name: 'Studio Fox' }] },
  relations: {
    edges: [
      { relationType: 'SEQUEL', node: { id: 2, type: 'ANIME', format: 'TV', isAdult: false } },
      { relationType: 'ADAPTATION', node: { id: 3, type: 'MANGA', format: 'MANGA', isAdult: false } },
      { relationType: 'OTHER', node: { id: 4, type: 'ANIME', format: 'MUSIC', isAdult: false } },
      { relationType: 'CHARACTER', node: { id: 5, type: 'ANIME', format: 'TV', isAdult: false } },
    ],
  },
  ...change,
});

describe('AnimeFactsStore', () => {
  let dir: string;
  const fetchMock = vi.fn();
  const answer = (media: object[]) =>
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ data: { Page: { media } } })));
  beforeEach(() => {
    endAniListBreak();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'facts-'));
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('reads and keeps an entry, without manga, music and shared characters', async () => {
    answer([node(1, { startDate: { year: 2026, month: 4, day: null } })]);
    await new AnimeFactsStore(dir).refresh([1, 1]);
    expect(new AnimeFactsStore(dir).get(1)).toMatchObject({
      title: 'Paper Fox', native: '紙の狐', overview: 'One\n\nTwo words', rating: 8.1, startDate: '2026-04',
      endDate: '', backdrop: 'c', studios: ['Studio Fox'], relations: [{ id: 2, type: 'SEQUEL' }],
    });
  });

  it('asks every day for what airs and every week for what is finished', async () => {
    answer([node(1), node(2, { status: 'RELEASING' })]);
    const store = new AnimeFactsStore(dir);
    await store.refresh([1, 2]);
    await store.refresh([1, 2]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.useFakeTimers({ now: Date.now() + 25 * 60 * 60_000 });
    await store.refresh([1, 2]);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).variables).toEqual({ ids: [2] });
  });

  it('keeps what aired today when AniList only names what is still to come', async () => {
    const airing = (...episodes: [number, string][]) =>
      answer([node(2, {
        status: 'RELEASING',
        airingSchedule: { nodes: episodes.map(([episode, time]) => ({ episode, airingAt: Date.parse(time) / 1000 })) },
      })]);
    const store = new AnimeFactsStore(dir);
    vi.useFakeTimers();
    const read = async (now: string) => {
      vi.setSystemTime(Date.parse(now));
      await store.refresh([2]);
      return store.get(2)?.airings?.map(({ episode }) => episode);
    };
    airing([4, '2026-04-10T15:00:00Z'], [5, '2026-04-17T15:00:00Z']);
    expect(await read('2026-04-09T16:00:00Z')).toEqual([4, 5]);
    // The next one was moved
    airing([5, '2026-04-18T15:00:00Z']);
    expect(await read('2026-04-10T17:00:00Z')).toEqual([4, 5]);
    expect(store.get(2)?.airings?.[1].at).toBe('2026-04-18T15:00:00.000Z');
    expect(await read('2026-04-13T17:00:00Z')).toEqual([5]);
  });

  it('keeps what it has when AniList does not answer', async () => {
    answer([node(2, { status: 'RELEASING' })]);
    const store = new AnimeFactsStore(dir);
    await store.refresh([2]);
    fetchMock.mockImplementation(async () => new Response('', { status: 404 }));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.useFakeTimers({ now: Date.now() + 25 * 60 * 60_000 });
    await store.refresh([2]);
    expect(store.get(2)?.title).toBe('Paper Fox');
  });
});
