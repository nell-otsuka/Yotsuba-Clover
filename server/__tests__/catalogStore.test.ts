import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CatalogStore } from '../store/catalogStore.js';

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
  it('persists Not Installed catalog titles and deduplicates by tmdbId + category', () => {
    const dir = makeTmpDir();
    const store1 = new CatalogStore(dir);

    store1.upsert({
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

    // Upsert same tmdbId + category should replace instead of duplicating
    store1.upsert({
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

    const store2 = new CatalogStore(dir);
    expect(store2.list()).toHaveLength(1);
    expect(store2.list()[0].title).toBe('Frieren: Beyond Journey’s End');

    expect(store2.remove('tmdb-123-updated')).toBe(true);
    expect(store2.list()).toHaveLength(0);
  });
});
