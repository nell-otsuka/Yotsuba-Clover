import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadUnifiedLibrary } from '../services/libraryCatalog.js';
import { CatalogStore } from '../store/catalogStore.js';
import { answerWith, createClients, createEpisode, series, session } from './helpers/library.js';

const syncers = { syncAddedDate: vi.fn(), syncCustomArtwork: vi.fn() };
const film = { Id: 'film', Name: 'Quiet Bay', Type: 'Movie', ProviderIds: { Tmdb: '60' } };
const episodes = [
  createEpisode(1, 1, 'Pilot'),
  createEpisode(1, 2, 'Low Tide'),
  createEpisode(0, 1, 'Harbour Lights: Last Crossing', {
    PremiereDate: '2022-05-10T00:00:00Z',
  }),
];
const jellyfinRoutes = {
  '/Views': [
    { Id: 'movies', Name: 'Movies', CollectionType: 'movies' },
    { Id: 'tv', Name: 'Series', CollectionType: 'tvshows' },
  ],
  'IncludeItemTypes=Episode': episodes,
  'ParentId=movies': [film],
  'ParentId=tv': [series],
};
const asItems = (routes: Record<string, unknown[]>) =>
  Object.fromEntries(Object.entries(routes).map(([key, Items]) => [key, { Items }]));
const relatedMovie = {
  mediaType: 'movie',
  title: 'Harbour Lights: Last Crossing',
  releaseDate: '2022-05-10',
};

describe('loadUnifiedLibrary', () => {
  let dir: string;
  let catalog: CatalogStore;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-library-'));
    catalog = new CatalogStore(dir);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const load = async (results: unknown[]) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(answerWith({ ...asItems(jellyfinRoutes), '/api/v1/search': { results } }))
    );
    const { items } = await loadUnifiedLibrary({ ...createClients(), catalog }, session, syncers);
    return items;
  };

  it('lists installed titles with their size, and saved ones that are not installed', async () => {
    const entry = {
      format: 'movie' as const,
      category: 'movies' as const,
      year: '2020',
      overview: '',
      poster: '',
      backdrop: '',
      genres: [],
      rating: 0,
      runtimeMin: 90,
      releaseStatus: '',
      studio: '',
    };
    catalog.upsert({ ...entry, id: 'saved', tmdbId: 70, title: 'Far Shore' });
    catalog.upsert({ ...entry, id: 'installed', tmdbId: 60, title: 'Quiet Bay' });
    const later = Date.now() + 60 * 60_000;
    vi.spyOn(Date, 'now').mockReturnValue(later);
    const items = await load([]);
    expect(items.map((item) => item.title).sort()).toEqual([
      'Far Shore',
      'Harbour Lights',
      'Quiet Bay',
    ]);
    expect(items.find((item) => item.tmdbId === 50)).toMatchObject({ sizeGB: 3 });
    // What is installed needs no saved entry any more
    expect(catalog.list().map((saved) => saved.tmdbId)).toEqual([70]);
  });

  it('shows Specials for a series that has some', async () => {
    const items = await load([]);
    expect(items.find((item) => item.tmdbId === 50)?.hasSpecials).toBe(true);
  });

  it('does not take the movie of a normal series for a special', async () => {
    const items = await load([relatedMovie]);
    expect(items.find((item) => item.tmdbId === 50)?.hasSpecials).toBeUndefined();
  });

  it('still lists everything when Seerr does not answer', async () => {
    const { seerr, ...clients } = createClients();
    const answer = answerWith(asItems(jellyfinRoutes));
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: unknown) => {
        if (String(url).startsWith('http://seerr')) throw new Error('offline');
        return answer(url);
      })
    );
    const { items } = await loadUnifiedLibrary({ ...clients, seerr, catalog }, session, syncers);
    expect(items).toHaveLength(2);
  });
});
