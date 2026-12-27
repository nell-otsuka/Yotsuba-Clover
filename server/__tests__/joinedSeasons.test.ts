import { describe, expect, it } from 'vitest';
import { AnimeRun, findJoined } from '../services/joinedSeasons.js';

/** One episode a week, in seasons of these lengths. */
const listEpisodes = (...lengths: number[]) =>
  lengths
    .flatMap((length, s) => Array.from({ length }, (_, i) => ({ season: s + 1, number: i + 1 })))
    .map((episode, week) => ({ ...episode, airDate: dayOf(week) }));
const dayOf = (week: number) =>
  new Date(Date.UTC(2020, 0, 5 + week * 7)).toISOString().slice(0, 10);
const run = (from: number, episodes: number, more: Partial<AnimeRun> = {}): AnimeRun => ({
  format: 'TV',
  episodes,
  start: dayOf(from),
  end: dayOf(from + episodes - 1),
  ...more,
});

describe('Seasons that are one run', () => {
  const episodes = listEpisodes(13, 11, 9, 6);

  it('are joined when one entry has all of them, whatever extras there are', () => {
    const joined = {
      1: { from: 1, to: 13 },
      2: { from: 14, to: 24 },
      3: { from: 25, to: 33 },
      4: { from: 34, to: 39 },
    };
    expect(findJoined(episodes, [run(0, 39)])).toEqual(joined);
    const special = { season: 0, number: 1, airDate: '2020-05-01' };
    const extra = run(0, 39, { format: 'OVA' });
    expect(findJoined([special, ...episodes].reverse(), [extra, run(0, 39)])).toEqual(joined);
  });

  it('stay as they are when each has its own entry, or another one follows', () => {
    const three = [run(0, 12), run(12, 12), run(24, 12)];
    expect(findJoined(listEpisodes(12, 12, 12), three)).toBeUndefined();
    const five = listEpisodes(13, 11, 9, 6, 12);
    expect(findJoined(five, [run(0, 39), run(39, 12)])).toBeUndefined();
  });

  it('stay as they are when anything is not certain', () => {
    expect(findJoined(episodes, undefined)).toBeUndefined();
    expect(findJoined(episodes, [run(0, 38)])).toBeUndefined();
    expect(findJoined(episodes, [run(0, 39, { episodes: null, end: '' })])).toBeUndefined();
    expect(findJoined(episodes, [run(0, 39, { end: dayOf(40) })])).toBeUndefined();
    expect(findJoined(episodes, [run(0, 39), run(0, 39)])).toBeUndefined();
    expect(findJoined(listEpisodes(39), [run(0, 39)])).toBeUndefined();
    const withGap = episodes.map((e) => ({ ...e, season: e.season > 1 ? e.season + 1 : 1 }));
    expect(findJoined(withGap, [run(0, 39)])).toBeUndefined();
  });
});
