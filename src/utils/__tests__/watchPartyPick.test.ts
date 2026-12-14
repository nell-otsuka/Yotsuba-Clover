import { describe, expect, it } from 'vitest';
import { reactToPick } from '../watchPartyPick';

const here = { itemId: 'show', season: 1, episode: 4 };

describe('reactToPick', () => {
  it('follows an episode someone picks in the same show', () => {
    expect(reactToPick({ itemId: 'show', season: 2, episode: 1, chosen: true }, here)).toEqual({
      kind: 'follow',
      season: 2,
      episode: 1,
    });
  });

  it('does nothing when it is the episode playing here, so nobody loops', () => {
    expect(reactToPick({ itemId: 'show', season: 1, episode: 4, chosen: true }, here)).toEqual({
      kind: 'none',
    });
  });

  it('only tells about another episode someone had open when joining', () => {
    expect(reactToPick({ itemId: 'show', season: 1, episode: 7, chosen: false }, here)).toEqual({
      kind: 'tell',
    });
  });

  it('tells what they watch when it is another title', () => {
    expect(reactToPick({ itemId: 'movie', chosen: true }, here)).toEqual({ kind: 'tell' });
  });

  it('does nothing for the same movie', () => {
    expect(reactToPick({ itemId: 'movie', chosen: false }, { itemId: 'movie' })).toEqual({
      kind: 'none',
    });
  });
});
