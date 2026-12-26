import { describe, expect, it } from 'vitest';
import { areCollections, listCollections } from '../services/collections.js';

const [anime, movies, tv] = listCollections(null, ['anime', 'movies', 'tv'], 'me');

describe('collections of the host', () => {
  it('are the usual ones that have a library until an admin changes them', () => {
    expect([anime, movies, tv].map((c) => c.name)).toEqual(['Anime', 'Movies', 'TV Shows']);
    expect(listCollections(null, ['tv'], 'me')).toEqual([tv]);
  });

  it('are only sent to the people who see them, without saying who else does', () => {
    const saved = [
      { ...tv, shownTo: ['me', 'you'] },
      { ...anime, shownTo: [] },
      { ...movies, name: 'Films' },
    ];
    expect(listCollections(saved, [], 'me')).toEqual([tv, { ...movies, name: 'Films' }]);
    expect(listCollections(saved, [], 'they').map((c) => c.id)).toEqual(['movies']);
  });

  it('are refused when someone could end up without a page or two share an address', () => {
    expect(areCollections(null)).toBe(true);
    expect(areCollections([movies, tv])).toBe(true);
    expect(areCollections([])).toBe(false);
    expect(areCollections([{ ...movies, shownTo: ['me'] }])).toBe(false);
    expect(areCollections([movies, movies])).toBe(false);
    expect(areCollections([{ ...movies, id: 'settings' }])).toBe(false);
    expect(areCollections([{ ...movies, id: '../x' }])).toBe(false);
    expect(areCollections([{ ...movies, name: ' ' }])).toBe(false);
    expect(areCollections([{ ...movies, kinds: ['music'] }])).toBe(false);
    expect(areCollections([{ ...movies, fromYear: '2000' }])).toBe(false);
  });
});
