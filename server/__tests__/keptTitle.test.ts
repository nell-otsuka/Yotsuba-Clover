import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepTitle, KeptTitle } from '../services/keptTitle.js';
import { CatalogStore } from '../store/catalogStore.js';

const alien: KeptTitle = {
  id: 'jf-1f093369aebeedb2782bcbc5859822bf',
  tmdbId: 348,
  category: 'movies',
  format: 'movie',
  title: 'Alien',
  year: '1979',
  rating: 8.2,
  overview: '',
  genres: ['Horror'],
  runtimeMin: 117,
  releaseStatus: 'Released',
  studio: 'Brandywine Productions',
};

const tmdbPoster = 'https://image.tmdb.org/t/p/w500/poster.jpg';
const tmdbBackdrop = 'https://image.tmdb.org/t/p/w1280/backdrop.jpg';

describe('keepTitle', () => {
  let dir: string;
  let catalog: CatalogStore;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-kept-'));
    catalog = new CatalogStore(dir);
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('keeps the title with the TMDB pictures, not the deleted Jellyfin ones', async () => {
    const getMediaDetail = vi.fn().mockResolvedValue({ poster: tmdbPoster, backdrop: tmdbBackdrop });
    const jellyfinPictures = { poster: '/api/library/image/1f09/Primary', backdrop: '/api/library/image/1f09/Backdrop' };

    const kept = await keepTitle(catalog, { getMediaDetail }, { ...alien, ...jellyfinPictures } as KeptTitle);

    expect(getMediaDetail).toHaveBeenCalledWith('movie', 348);
    expect(kept).toMatchObject({ id: alien.id, title: 'Alien', poster: tmdbPoster, backdrop: tmdbBackdrop });
    expect(new CatalogStore(dir).list()).toEqual([kept]);
  });

  it('asks TMDB for a series as tv', async () => {
    const getMediaDetail = vi.fn().mockResolvedValue({ poster: tmdbPoster, backdrop: '' });

    const kept = await keepTitle(catalog, { getMediaDetail }, { ...alien, format: 'anime-series' });

    expect(getMediaDetail).toHaveBeenCalledWith('tv', 348);
    expect(kept.backdrop).toBe(tmdbPoster);
  });

  it('keeps the title without pictures when TMDB cannot be reached', async () => {
    const getMediaDetail = vi.fn().mockRejectedValue(new Error('Seerr is down'));

    const kept = await keepTitle(catalog, { getMediaDetail }, alien);

    expect(kept).toMatchObject({ title: 'Alien', poster: '', backdrop: '' });
  });
});
