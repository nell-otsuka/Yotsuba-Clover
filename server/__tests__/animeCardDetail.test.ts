import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadAnimeCard } from '../services/animeCardDetail.js';
import { loadJellyfinItemDetail } from '../services/libraryDetail.js';
import { readSavedWatchState } from '../services/watchState.js';
import { create, facts, HALVES } from './helpers/animeLibrary.js';
import { answerWith, createClients, createEpisode, series, session } from './helpers/library.js';

const played = (at: string) => ({ UserData: { Played: true, LastPlayedDate: at } });
const FILES = [
  createEpisode(1, 1, 'Paper', played('2026-02-01T00:00:00Z')),
  createEpisode(1, 4, 'Fox', { PremiereDate: '2026-07-05T00:00:00Z' }),
  createEpisode(7, 1, 'Unknown'),
];
const season = (number: number) => ({
  episodes: [1, 2, 3].map((n) => ({
    episodeNumber: n, seasonNumber: number, name: `Part ${number}-${n}`, airDate: `2026-0${number}-0${n}`,
  })),
});
const ROUTES = {
  '/Shows/series/Episodes': { Items: FILES },
  '/Items/series': { ...series, ProviderIds: { Tmdb: '50', Tvdb: '5' } },
  '/Items/ep-1-1': FILES[0],
  '/season/1': season(1),
  '/season/2': season(2),
  '/api/v1/tv/50': { id: 50, name: 'Paper Fox', seasons: [{ seasonNumber: 1 }, { seasonNumber: 2 }] },
  '/api/v1/movie/90': { id: 90, title: 'Paper Fox Movie', runtime: 90 },
};

function setup(key: string | null = 'tv:50') {
  vi.stubGlobal('fetch', vi.fn(answerWith(ROUTES)));
  const second = facts(2, { startDate: '2026-07-05', relations: [{ id: 9, type: 'SEQUEL' }, { id: 1, type: 'PREQUEL' }] });
  const known = [facts(1), second, facts(9, { format: 'MOVIE', startDate: '2027-01-01' })];
  const anime = create(HALVES, known, [{ id: 2, progress: 2, status: 'CURRENT', seenAt: '2026-08-01T00:00:00Z' }]);
  const links = { find: async () => (key ? { key, source: 'list' as const } : null) };
  return { ...createClients(), anime, links };
}

afterEach(() => vi.unstubAllGlobals());

describe('the page of an AniList entry', () => {
  it('has the files of the entry, and what is missing with its real number', async () => {
    const card = await loadAnimeCard(setup(), session, 2, 'series');
    expect(card).toMatchObject({ id: 'al-2', title: 'Name 2', tmdbId: 50, format: 'anime-series' });
    expect(card!.episodes.map((ep) => [ep.season, ep.number, ep.title, ep.downloaded, ep.watched])).toEqual([
      [1, 4, 'Fox', true, false],
      [1, 5, 'Part 2-2', false, true],
      [1, 6, 'Part 2-3', false, false],
    ]);
    expect(card!.related.map(({ item, relation }) => [item.entryId, relation])).toEqual([[1, 'PREQUEL'], [9, 'SEQUEL']]);
  });

  it('opens without anything installed, also when TMDB does not know the title', async () => {
    const card = await loadAnimeCard(setup(), session, 1);
    expect(card!.episodes.map((ep) => [ep.season, ep.number, ep.downloaded])).toEqual([[1, 1, false], [1, 2, false], [1, 3, false]]);
    expect(await loadAnimeCard(setup(null), session, 1)).toMatchObject({ title: 'Name 1', tmdbId: 0, episodes: [] });
  });

  it('shows a movie without episodes', async () => {
    const card = await loadAnimeCard(setup('movie:90'), session, 9);
    expect(card).toMatchObject({ format: 'anime-movie', tmdbId: 90, title: 'Name 9', episodes: [], joined: undefined });
  });

  it('answers nothing while AniList did not say what it is', async () => {
    expect(await loadAnimeCard(setup(), session, 404)).toBeNull();
  });

  it('leaves the card of the series what no entry has', async () => {
    const rest = await loadJellyfinItemDetail(setup(), session, 'series');
    expect(rest.episodes.map((ep) => [ep.season, ep.number])).toEqual([[7, 1]]);
  });
});

it('reads back how far every card was watched', async () => {
  const { jellyfin, anime } = setup();
  const saved = await readSavedWatchState(jellyfin, 'u1', 'tok', 'ep-1-1', {
    readCards: anime.createStateReader('u1', () => []),
  });
  // The end of the first entry starts nothing in the second
  expect(saved.cards!.map(({ id, watched, resumeEpisode }) => [id, Boolean(watched), resumeEpisode])).toEqual([
    ['al-1', true, undefined], ['al-2', false, undefined], ['jf-series', false, undefined],
  ]);
});
