import { describe, expect, it } from 'vitest';
import { ScheduleEvent } from '../../types';
import {
  Collection,
  createCollectionId,
  DEFAULT_COLLECTIONS,
  EMPTY_COLLECTION,
  findCollection,
  findSaveFolder,
  isEventInCollection,
  isInCollection,
  setInCollection,
} from '../collections';
import { createItem } from './fixtures';

const collect = (rules: Partial<Collection>): Collection => ({
  ...EMPTY_COLLECTION,
  id: 'mine',
  name: 'Mine',
  ...rules,
});
const show = createItem({
  tmdbId: 7,
  category: 'tv',
  format: 'tv',
  year: '2019',
  genres: ['Drama', 'Crime'],
  studio: 'North',
  studios: ['North', 'South'],
  language: 'ko',
  libraryId: 'lib-1',
});

describe('collections', () => {
  it('keep every title where it was until someone changes them', () => {
    const home = (category: 'anime' | 'movies' | 'tv', format: typeof show.format) =>
      findCollection(createItem({ category, format }), DEFAULT_COLLECTIONS)?.id;
    expect(home('anime', 'anime-series')).toBe('anime');
    expect(home('anime', 'anime-movie')).toBe('anime');
    expect(home('movies', 'movie')).toBe('movies');
    expect(home('tv', 'tv')).toBe('tv');
    // Hosts without an anime library list anime with the others
    expect(home('movies', 'anime-movie')).toBe('movies');
    expect(home('tv', 'anime-series')).toBe('tv');
  });

  it('hold the titles that fit every rule, and one choice of each rule is enough', () => {
    expect(isInCollection(show, collect({ genres: ['Comedy', 'Crime'] }))).toBe(true);
    expect(isInCollection(show, collect({ genres: ['Crime'], languages: ['ko'] }))).toBe(true);
    expect(isInCollection(show, collect({ genres: ['Crime'], languages: ['en'] }))).toBe(false);
    expect(isInCollection(show, collect({ studios: ['South'], libraries: ['lib-1'] }))).toBe(true);
    expect(isInCollection(show, collect({ kinds: ['movie'] }))).toBe(false);
    expect(isInCollection(show, collect({ fromYear: 2019, toYear: 2019 }))).toBe(true);
    expect(isInCollection(show, collect({ fromYear: 2020 }))).toBe(false);
    expect(isInCollection({ ...show, year: '' }, collect({ toYear: 2020 }))).toBe(false);
    expect(isInCollection(show, collect({}))).toBe(false);
  });

  it('can go by the genres of AniList or of TMDB', () => {
    const anime = { ...show, genres: ['Mecha'], tmdbGenres: ['Drama'] };
    const mecha = collect({ genres: ['Mecha'] });
    expect(isInCollection(anime, mecha)).toBe(true);
    expect(isInCollection(anime, { ...mecha, genreSource: 'tmdb' })).toBe(false);
    expect(isInCollection(anime, collect({ genres: ['Drama'], genreSource: 'tmdb' }))).toBe(true);
    expect(isInCollection(show, collect({ genres: ['Drama'], genreSource: 'tmdb' }))).toBe(true);
  });

  it('let a title be put in and taken out by hand', () => {
    const drama = collect({ genres: ['Drama'] });
    const without = setInCollection(show, drama, false);
    expect(isInCollection(show, without)).toBe(false);
    expect(setInCollection(show, without, true)).toEqual(drama);

    const picked = setInCollection(show, collect({}), true);
    // Also once it is installed and has another id
    expect(isInCollection({ ...show, id: 'other' }, picked)).toBe(true);
    expect(setInCollection(show, picked, false)).toEqual(collect({}));
  });

  it('show a title in the collection it was opened from', () => {
    const all = [collect({ id: 'a', kinds: ['tv'] }), collect({ id: 'b', genres: ['Crime'] })];
    expect(findCollection(show, all)?.id).toBe('a');
    expect(findCollection(show, all, 'b')?.id).toBe('b');
    expect(findCollection(show, [])).toBeUndefined();
  });

  it('say where new titles are saved, the first one that does', () => {
    const all = [
      collect({ id: 'a', kinds: ['tv'], movieFolder: '/films' }),
      collect({ id: 'b', genres: ['Crime'], seriesFolder: '/crime' }),
      collect({ id: 'c', kinds: ['tv'], seriesFolder: '/series' }),
    ];
    expect(findSaveFolder(show, all)).toBe('/crime');
    expect(findSaveFolder({ ...show, genres: [] }, all)).toBe('/series');
    expect(findSaveFolder(show, all.slice(0, 1))).toBeUndefined();
  });

  it('sort releases like the title they belong to', () => {
    const event = { mediaId: 'x', source: 'radarr', category: 'movies' } as ScheduleEvent;
    const [, movies, tv] = DEFAULT_COLLECTIONS;
    expect(isEventInCollection(event, undefined, movies)).toBe(true);
    expect(isEventInCollection(event, undefined, tv)).toBe(false);
    expect(isEventInCollection(event, show, tv)).toBe(true);
  });

  it('get an address of their own from their name', () => {
    expect(createCollectionId('Été à Tokyo!', [])).toBe('ete-a-tokyo');
    expect(createCollectionId('Movies', ['movies', 'movies-2'])).toBe('movies-3');
    expect(createCollectionId('Settings', [])).toBe('settings-2');
    expect(createCollectionId('映画', [])).toBe('collection');
  });
});
