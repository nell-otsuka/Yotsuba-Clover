import { describe, expect, it } from 'vitest';
import { listCategories, readLibraries } from '../services/mediaLibraries.js';

const view = (Id: string, Name: string, CollectionType?: string) => ({ Id, Name, CollectionType });

describe('readLibraries', () => {
  it('goes by the type of a library, whatever its name and language', () => {
    const libraries = readLibraries([
      view('1', 'Filme', 'movies'),
      view('2', 'Séries', 'tvshows'),
      view('3', 'Animés', 'tvshows'),
      view('4', 'Alles'),
      view('5', 'TV Music', 'music'),
      view('6', 'Sammlungen', 'boxsets'),
    ]);
    expect(libraries.map(({ id, type, use }) => [id, type, use])).toEqual([
      ['1', 'movies', 'normal'],
      ['2', 'tv', 'normal'],
      ['3', 'tv', 'anime'],
      ['4', 'mixed', 'normal'],
    ]);
  });

  it('follows what an admin chose', () => {
    const views = [view('1', 'Anime', 'tvshows'), view('2', 'Ghibli', 'movies')];
    const libraries = readLibraries(views, { '1': 'normal', '2': 'anime' });
    expect(libraries.map((l) => l.use)).toEqual(['normal', 'anime']);
  });
});

describe('listCategories', () => {
  it('lists only categories with a library', () => {
    expect(listCategories(readLibraries([view('1', 'Shows', 'tvshows')]))).toEqual(['tv']);
    expect(listCategories(readLibraries([view('1', 'All')]))).toEqual(['movies', 'tv']);
    const hidden = readLibraries(
      [view('1', 'Kids', 'movies'), view('2', 'Shows', 'tvshows')],
      { '1': 'hidden' }
    );
    expect(listCategories(hidden)).toEqual(['tv']);
  });

  it('lists all of them while there is no library', () => {
    expect(listCategories([])).toEqual(['anime', 'movies', 'tv']);
  });
});
