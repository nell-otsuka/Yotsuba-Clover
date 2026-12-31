import { describe, expect, it } from 'vitest';
import type { EpisodeItem, RelatedEntry } from '../../types';
import { findSequel, listRelations } from '../animeCards';
import { buildAniListQuery, isOnAniList } from '../anilist';
import { findByAddress, findOwner, findOwners, holdsEpisodes, isSameCard, isSameTitle, parseCardId } from '../cards';
import { EMPTY_COLLECTION, isInCollection, setInCollection } from '../collections';
import { applySavedWatchState, listMarked } from '../watchProgress';
import { createDownload, createItem } from './fixtures';

/** One season of six episodes that is two entries, and a special that is a third. */
const first = createItem({ id: 'al-1', entryId: 1, jellyfinId: 's', tmdbId: 50, joined: { 1: { from: 1, to: 3 } } });
const second = createItem({ id: 'al-2', entryId: 2, jellyfinId: 's', tmdbId: 50, joined: { 1: { from: -2, to: 3 } } });
const ova = createItem({ id: 'al-3', entryId: 3, jellyfinId: 's', tmdbId: 50, joined: { 0: { from: 0, to: 1, numbers: { 2: 1 } } } });
const rest = createItem({ id: 'jf-s', jellyfinId: 's', tmdbId: 50, isRest: true });
const other = createItem({ id: 'jf-o', jellyfinId: 'o', tmdbId: 51 });
const cards = [first, second, ova, other];

describe('which card something belongs to', () => {
  it('knows the episodes of a card by their real numbers', () => {
    const held = (card: typeof first, season: number) =>
      [1, 2, 3, 4, 5, 6].filter((number) => holdsEpisodes(card, season, [number]));
    expect([held(first, 1), held(second, 1), held(ova, 0), held(ova, 1)]).toEqual([[1, 2, 3], [4, 5, 6], [2], []]);
  });

  it('tells two entries of one series apart, but not from the series itself', () => {
    expect(isSameTitle(first, second)).toBe(false);
    expect(isSameTitle(first, { tmdbId: 50, format: 'anime-series' })).toBe(true);
    expect(isSameTitle(first, { tmdbId: 50, format: 'anime-movie' })).toBe(false);
    expect(isSameCard(second, { ...second, id: 'other' })).toBe(true);
    expect(isSameCard(first, second)).toBe(false);
  });

  it('puts a download on the card with its episodes', () => {
    const part = (episodes: number[], season = 1) =>
      createDownload({ tmdbId: 50, season, episodes: episodes.map((number) => ({ number })) as never });
    const ids = (items: typeof cards) => items.map(({ id }) => id);
    expect(ids(findOwners(cards, part([5])))).toEqual(['al-2']);
    expect(ids(findOwners(cards, part([3, 4])))).toEqual(['al-1', 'al-2']);
    expect(ids(findOwners(cards, part([2], 0)))).toEqual(['al-3']);
    expect(ids(findOwners(cards, { ...part([]), entryId: 2 }))).toEqual(['al-2']);
    // What no entry has is with the rest of the series
    expect(findOwner([...cards, rest], part([1], 7))).toBe(rest);
  });

  it('opens addresses from before there were cards', () => {
    expect(findByAddress(cards, 'jf-s', { season: 1, episode: 5 })).toBe(second);
    expect(findByAddress(cards, 'jf-s')).toBe(first);
    expect(findByAddress(cards, 'tmdb-tv-50', { season: 0, episode: 2 })).toBe(ova);
    expect(findByAddress(cards, 'al-3')).toBe(ova);
    expect(findByAddress(cards, 'jf-x')).toBeUndefined();
    expect(['al-7', 'al-', 'jf-7'].map(parseCardId)).toEqual([7, null, null]);
  });
});

describe('what a card is on AniList', () => {
  it('is its own entry, with the number that counts there', () => {
    const query = buildAniListQuery(second, [], 1, 5);
    expect(query).toMatchObject({ key: 'al-2:1', season: 1, episode: 2, isMovie: false });
    expect(query.legacyKey).toBeUndefined();
  });

  it('is nothing for the specials beside it', () => {
    const at = (season: number, number: number, more = {}) => ({ season, number, ...more }) as EpisodeItem;
    expect(isOnAniList(first, at(1, 2))).toBe(true);
    expect(isOnAniList(first, at(0, 2))).toBe(false);
    expect(isOnAniList(ova, at(0, 2))).toBe(true);
    // A series that is one title still finds the entry of its specials
    expect(isOnAniList({ ...rest, isRest: undefined }, at(0, 2))).toBe(true);
    expect([at(1, 2, { unnumbered: true }), null].map((ep) => isOnAniList(first, ep))).toEqual([false, false]);
  });

  it('takes its own state from what was saved for the series', () => {
    const saved = {
      id: 'jf-s', watched: true, resumeEpisode: 9,
      cards: [{ id: 'al-1', watched: true }, { id: 'al-2', resumeSeason: 1, resumeEpisode: 5 }],
    };
    expect(applySavedWatchState(second, saved as never)).toMatchObject({ watched: undefined, resumeEpisode: 5 });
  });

  it('marks its specials only when it has nothing else', () => {
    const ep = (season: number, number: number) => ({ season, number, downloaded: true }) as EpisodeItem;
    expect(listMarked([ep(1, 4), ep(0, 1)])).toEqual([{ season: 1, number: 4 }]);
    expect(listMarked([ep(0, 2)])).toEqual([{ season: 0, number: 2 }]);
  });
});

describe('what AniList links to a card', () => {
  const link = (relation: string, item: typeof first): RelatedEntry => ({ relation, item: { ...item, libraryStatus: 'discover' } });
  const opened = { ...first, related: [link('SEQUEL', second), link('SIDE_STORY', ova)] };

  it('is shown as it is in the library, with how it belongs to it', () => {
    const shown = listRelations(opened, [first, second]);
    expect(shown.map(({ item, note }) => [item.id, item.libraryStatus, note])).toEqual([
      ['al-2', 'ready', 'Sequel'], ['al-3', 'discover', 'Side Story'],
    ]);
  });

  it('names no link for what is further away in the series', () => {
    const far = { ...first, related: [link('SAME_SERIES', ova)] };
    expect(listRelations(far, []).map(({ note }) => note)).toEqual([undefined]);
  });

  it('goes on with the sequel once that is installed', () => {
    expect(findSequel(opened, cards)).toBe(second);
    expect(findSequel(opened, [first, { ...second, libraryStatus: 'saved' }])).toBeUndefined();
    expect(findSequel({ ...first, related: [] }, cards)).toBeUndefined();
  });
});

describe('collections', () => {
  const all = { ...EMPTY_COLLECTION, id: 'c', name: 'C', kinds: ['anime-series' as const] };
  const none = { ...EMPTY_COLLECTION, id: 'n', name: 'N' };

  it('take a single card in or out', () => {
    const without = setInCollection(second, all, false);
    expect([first, second].map((item) => isInCollection(item, without))).toEqual([true, false]);
    expect(isInCollection(second, setInCollection(second, without, true))).toBe(true);
    const withOne = setInCollection(second, none, true);
    expect([first, second].map((item) => isInCollection(item, withOne))).toEqual([false, true]);
  });

  it('keep what was chosen for the whole series until a card says something else', () => {
    const chosen = { ...none, added: ['tv:50'] };
    expect([first, second].map((item) => isInCollection(item, chosen))).toEqual([true, true]);
    const without = setInCollection(first, chosen, false);
    expect([first, second].map((item) => isInCollection(item, without))).toEqual([false, true]);
  });
});
