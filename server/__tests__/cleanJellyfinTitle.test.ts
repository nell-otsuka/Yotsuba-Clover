import { describe, expect, it } from 'vitest';
import { cleanJellyfinTitle } from '../routes/libraryRoutes.js';

describe('cleanJellyfinTitle', () => {
  it('strips Radarr/Sonarr provider tags and folder year during Jellyfin re-scan', () => {
    expect(cleanJellyfinTitle('Inception (2010) [tmdbid-27205]')).toBe('Inception');
    expect(cleanJellyfinTitle('Spirited Away [tmdbid-129]')).toBe('Spirited Away');
    expect(cleanJellyfinTitle('Dune (2021) [imdbid-tt1160419]')).toBe('Dune');
  });

  it('preserves normal titles without provider tags', () => {
    expect(cleanJellyfinTitle('2001: A Space Odyssey')).toBe('2001: A Space Odyssey');
    expect(cleanJellyfinTitle('Nineteen Eighty-Four (1984)')).toBe('Nineteen Eighty-Four (1984)');
    expect(cleanJellyfinTitle('Frieren: Beyond Journey\'s End')).toBe('Frieren: Beyond Journey\'s End');
  });
});
