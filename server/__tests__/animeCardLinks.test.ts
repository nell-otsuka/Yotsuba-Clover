import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnimeRecommendations } from '../services/animeRecommendations.js';
import { saveCustomArtwork } from '../services/artworkHandlers.js';
import type { JellyfinClient } from '../services/jellyfinClient.js';
import { mapCatalogEntry, removeCatalogEntry } from '../services/libraryItemMapper.js';
import { ArtworkStore } from '../store/artworkStore.js';
import { CatalogStore } from '../store/catalogStore.js';
import { create, facts, HALVES } from './helpers/animeLibrary.js';

describe('the links of a card', () => {
  afterEach(() => vi.unstubAllGlobals());
  const relations = [{ id: 2, type: 'SEQUEL' }, { id: 9, type: 'PREQUEL' }];
  const known = [facts(1, { relations }), facts(2, { startDate: '2026-07-05' }), facts(9, { startDate: '2020-01-01' }), facts(4)];

  it('are in the order they came out', async () => {
    const related = await create(HALVES, known).listRelated(1);
    expect(related.map(({ relation, item }) => [relation, item.id, item.title])).toEqual([
      ['PREQUEL', 'al-9', 'Name 9'], ['SEQUEL', 'al-2', 'Name 2'],
    ]);
  });

  it('lead to the whole series, but not on through shared characters', async () => {
    const link = (id: number, type: string) => ({ relations: [{ id, type }] });
    const far = [
      facts(1, { ...link(9, 'PREQUEL'), startDate: '2024-01-01' }), facts(2, { startDate: '2025-01-01' }),
      facts(9, { ...link(8, 'SIDE_STORY'), startDate: '2023-01-01' }), facts(8, { ...link(7, 'OTHER'), startDate: '2022-01-01' }), facts(7),
    ];
    const library = create(HALVES, far, [], 'anilist', { recommendations: { list: async () => [8, 7] } });
    expect((await library.listRelated(1)).map(({ relation, item }) => [relation, item.id])).toEqual([
      ['SAME_SERIES', 'al-8'], ['PREQUEL', 'al-9'], ['SAME_SERIES', 'al-2'],
    ]);
    expect((await library.listRecommended(1)).map(({ key }) => key)).toEqual(['al:7']);
  });

  it('are not recommended again, and neither is what nobody knows', async () => {
    const recommendations = { list: async () => [2, 4, 404] };
    const found = await create(HALVES, known, [], 'anilist', { recommendations }).listRecommended(1);
    expect(found.map(({ key, item }) => [key, item.title])).toEqual([['al:4', 'Name 4']]);
  });

  it('only counts recommendations that people voted for', async () => {
    const node = (id: number, rating: number, isAdult = false) => ({ rating, mediaRecommendation: { id, isAdult } });
    const nodes = [node(5, 9), node(6, 0), node(7, 3, true), { rating: 4, mediaRecommendation: null }];
    const media = [{ recommendations: { nodes } }];
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: { Page: { media } } })));
    expect(await new AnimeRecommendations().list(1)).toEqual([5]);
  });
});

describe('what is kept for a card', () => {
  let dir: string;
  let artwork: ArtworkStore;
  let catalog: CatalogStore;
  const PICTURE = `data:image/png;base64,${Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').toString('base64')}`;
  const saved = (id: string, entryId?: number) => ({
    id, tmdbId: 50, entryId, category: 'anime' as const, format: 'anime-series' as const, title: 'Paper Fox', year: '2026',
    rating: 8, poster: 'p', backdrop: 'b', overview: '', genres: [], runtimeMin: 24, releaseStatus: '', studio: '',
  });
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-card-'));
    artwork = new ArtworkStore(dir);
    catalog = new CatalogStore(dir);
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('are its own pictures, which Jellyfin does not get for the whole series', async () => {
    const jellyfin = { uploadItemImage: vi.fn(), getItem: vi.fn() } as unknown as JellyfinClient;
    const body = { tmdbId: 50, entryId: 2, mediaType: 'tv', jellyfinId: 's', type: 'Primary', dataUrl: PICTURE };
    const result = await saveCustomArtwork({ jellyfin, catalog, artwork }, { userId: 'u', jellyfinToken: 't' }, body);
    expect(result).toMatchObject({ ok: true, poster: expect.stringContaining('/anime/2/Primary'), backdrop: '' });
    expect(jellyfin.uploadItemImage).not.toHaveBeenCalled();
    const restarted = new ArtworkStore(dir);
    expect(mapCatalogEntry(catalog.upsert(saved('al-2', 2)), restarted).poster).toContain('/anime/2/Primary');
    expect(mapCatalogEntry(catalog.upsert(saved('al-3', 3)), restarted).poster).toBe('p');
  });

  it('leaves the list alone, or with what was saved before there were cards', () => {
    artwork.saveBuffer('tv', 50, 'Primary', Buffer.from('x'), 'image/png');
    artwork.saveBuffer('anime', 2, 'Primary', Buffer.from('x'), 'image/png');
    catalog.upsert(saved('al-2', 2));
    catalog.upsert(saved('tmdb-tv-50'));
    removeCatalogEntry(catalog, artwork, 'al-2', 'tv', 50);
    expect(catalog.list().map(({ id }) => id)).toEqual(['tmdb-tv-50']);
    expect([artwork.get('anime', 2), artwork.get('tv', 50)?.tmdbId]).toEqual([null, 50]);
    // The old one is shown as its first card
    removeCatalogEntry(catalog, artwork, 'al-1', 'tv', 50);
    expect(catalog.list()).toEqual([]);
  });
});
