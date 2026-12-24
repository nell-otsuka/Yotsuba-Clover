import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CatalogStore,
  isCatalogMetadataStale,
  METADATA_LONG_TTL_MS,
  METADATA_SHORT_TTL_MS,
} from '../store/catalogStore.js';

const tmpDirs: string[] = [];

function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-cat-'));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
  }
});

describe('CatalogStore', () => {
  it('persists Not Installed catalog titles and deduplicates by (mediaType, tmdbId)', () => {
    const dir = makeTmpDir();
    const store1 = new CatalogStore(dir);

    const initial = store1.upsert({
      id: 'tmdb-123',
      tmdbId: 123,
      category: 'anime',
      format: 'anime-series',
      title: 'Frieren',
      year: '2023',
      rating: 8.8,
      poster: '/poster.jpg',
      backdrop: '/backdrop.jpg',
      overview: 'Overview',
      genres: ['Fantasy'],
      runtimeMin: 25,
      releaseStatus: 'Returning Series',
      studio: 'Madhouse',
    });

    // Upsert same (mediaType, tmdbId) replaces instead of duplicating and preserves addedAt
    const updated = store1.upsert({
      id: 'tmdb-123-updated',
      tmdbId: 123,
      category: 'anime',
      format: 'anime-series',
      title: 'Frieren: Beyond Journey’s End',
      year: '2023',
      rating: 8.9,
      poster: '/poster.jpg',
      backdrop: '/backdrop.jpg',
      overview: 'Updated',
      genres: ['Fantasy'],
      runtimeMin: 25,
      releaseStatus: 'Returning Series',
      studio: 'Madhouse',
    });
    expect(updated.addedAt).toBe(initial.addedAt);

    const store2 = new CatalogStore(dir);
    expect(store2.list()).toHaveLength(1);
    expect(store2.list()[0].title).toBe('Frieren: Beyond Journey’s End');

    expect(store2.remove('tmdb-123-updated')).toBe(true);
    expect(store2.list()).toHaveLength(0);
  });

  it('keeps anime-movie and anime-series with the same tmdbId separate', () => {
    const dir = makeTmpDir();
    const store = new CatalogStore(dir);

    store.upsert({
      id: 'tmdb-movie-555',
      tmdbId: 555,
      category: 'anime',
      format: 'anime-movie',
      title: 'Anime Movie',
      year: '2024',
      rating: 8.0,
      poster: '/m.jpg',
      backdrop: '/mb.jpg',
      overview: '',
      genres: [],
      runtimeMin: 110,
      releaseStatus: 'Released',
      studio: 'Studio A',
    });
    store.upsert({
      id: 'tmdb-tv-555',
      tmdbId: 555,
      category: 'anime',
      format: 'anime-series',
      title: 'Anime Series',
      year: '2023',
      rating: 8.5,
      poster: '/t.jpg',
      backdrop: '/tb.jpg',
      overview: '',
      genres: [],
      runtimeMin: 24,
      releaseStatus: 'Finished',
      studio: 'Studio B',
    });

    expect(store.list()).toHaveLength(2);
    // Bare tmdbId without mediaType does not delete either entry
    expect(store.remove(555)).toBe(false);
    expect(store.list()).toHaveLength(2);

    // Typed remove deletes only the matching mediaType
    expect(store.remove(555, 'movie')).toBe(true);
    expect(store.list()).toHaveLength(1);
    expect(store.list()[0].format).toBe('anime-series');
  });

  it('tracks keptAt on upsert and removes only matching mediaType in removeByTmdb', () => {
    const dir = makeTmpDir();
    const store = new CatalogStore(dir);

    const first = store.upsert({
      id: 'tmdb-movie-321',
      tmdbId: 321,
      category: 'movies',
      format: 'movie',
      title: 'Movie',
      year: '2024',
      rating: 7.5,
      poster: '',
      backdrop: '',
      overview: '',
      genres: [],
      runtimeMin: 95,
      releaseStatus: 'Released',
      studio: '',
    });
    store.upsert({
      id: 'tmdb-tv-321',
      tmdbId: 321,
      category: 'tv',
      format: 'tv',
      title: 'Series',
      year: '2024',
      rating: 8.1,
      poster: '',
      backdrop: '',
      overview: '',
      genres: [],
      runtimeMin: 45,
      releaseStatus: 'Finished',
      studio: '',
    });
    expect(first.keptAt).toBeTruthy();

    expect(store.removeByTmdb(321, 'movie')).toBe(true);
    expect(store.list().map((e) => e.id)).toEqual(['tmdb-tv-321']);
    expect(store.removeByTmdb(0, 'tv')).toBe(false);
  });

  it('always syncs year from releaseDate in updateMetadata', () => {
    const dir = makeTmpDir();
    const store = new CatalogStore(dir);

    store.upsert({
      id: 'tmdb-movie-99',
      tmdbId: 99,
      category: 'movies',
      format: 'movie',
      title: 'Delayed Film',
      year: '2025',
      releaseDate: '2025-11-01',
      rating: 0,
      poster: '',
      backdrop: '',
      overview: '',
      genres: [],
      runtimeMin: 0,
      releaseStatus: 'Upcoming',
      studio: '',
    });

    const refreshedAt = '2026-12-01T00:00:00.000Z';
    expect(
      store.updateMetadata(99, 'movie', {
        releaseDate: '2027-03-15',
        metadataRefreshedAt: refreshedAt,
      })
    ).toBe(true);

    const entry = store.list()[0];
    expect(entry.releaseDate).toBe('2027-03-15');
    expect(entry.year).toBe('2027');
    expect(entry.metadataRefreshedAt).toBe(refreshedAt);
  });

  it('computes metadata staleness with 24h TTL for active/incomplete items and 7d otherwise', () => {
    const now = Date.parse('2026-12-15T12:00:00.000Z');
    const at = (deltaMs: number) => new Date(now - deltaMs).toISOString();

    expect(
      isCatalogMetadataStale(
        { tmdbId: 1, releaseStatus: 'Upcoming', runtimeMin: 100, metadataRefreshedAt: at(METADATA_SHORT_TTL_MS - 1000) },
        now
      )
    ).toBe(false);
    expect(
      isCatalogMetadataStale(
        { tmdbId: 1, releaseStatus: 'Upcoming', runtimeMin: 100, metadataRefreshedAt: at(METADATA_SHORT_TTL_MS) },
        now
      )
    ).toBe(true);
    expect(
      isCatalogMetadataStale(
        { tmdbId: 1, releaseStatus: 'Releasing', runtimeMin: 24, metadataRefreshedAt: at(METADATA_SHORT_TTL_MS) },
        now
      )
    ).toBe(true);
    expect(
      isCatalogMetadataStale(
        { tmdbId: 1, releaseStatus: 'Finished', runtimeMin: 0, metadataRefreshedAt: at(METADATA_SHORT_TTL_MS) },
        now
      )
    ).toBe(true);
    expect(
      isCatalogMetadataStale(
        { tmdbId: 1, releaseStatus: 'Finished', runtimeMin: 120, metadataRefreshedAt: at(METADATA_LONG_TTL_MS - 1000) },
        now
      )
    ).toBe(false);
    expect(
      isCatalogMetadataStale(
        { tmdbId: 1, releaseStatus: 'Finished', runtimeMin: 120, metadataRefreshedAt: at(METADATA_LONG_TTL_MS) },
        now
      )
    ).toBe(true);
  });
});
