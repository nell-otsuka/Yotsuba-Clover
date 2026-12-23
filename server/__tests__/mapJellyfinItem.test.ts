import { describe, expect, it } from 'vitest';
import { mapJellyfinItem } from '../routes/libraryRoutes.js';
import { JellyfinItemDto } from '../services/jellyfinClient.js';

describe('mapJellyfinItem', () => {
  it('returns empty metadata fields instead of fake placeholders when Jellyfin lacks data', () => {
    const raw: JellyfinItemDto = {
      Id: 'jf-123',
      Name: 'Untitled Show',
      Type: 'Series',
      ProductionYear: 2025,
      Status: 'Continuing',
    };

    const mapped = mapJellyfinItem(raw, 'anime', 'anime-series', new Map());

    expect(mapped.overview).toBe('');
    expect(mapped.genres).toEqual([]);
    expect(mapped.studio).toBe('');
    expect(mapped.studios).toBeUndefined();
  });

  it('preserves real overview, genres, and studios when Jellyfin provides them', () => {
    const raw: JellyfinItemDto = {
      Id: 'jf-456',
      Name: 'Real Show',
      Type: 'Series',
      Overview: 'A real synopsis.',
      Genres: ['Drama', 'Fantasy'],
      Studios: [{ Name: '  Madhouse  ' }, { Name: '' }, { Name: 'Madhouse' }, { Name: 'Toho' }],
    };

    const mapped = mapJellyfinItem(raw, 'anime', 'anime-series', new Map());

    expect(mapped.overview).toBe('A real synopsis.');
    expect(mapped.genres).toEqual(['Drama', 'Fantasy']);
    expect(mapped.studio).toBe('Madhouse');
    expect(mapped.studios).toEqual(['Madhouse', 'Toho']);
  });
});
