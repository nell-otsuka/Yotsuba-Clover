import { describe, expect, it } from 'vitest';
import { AniListEntry, AniListMatchResponse } from '../../api/anilistApi';
import { EpisodeItem, MediaItem } from '../../types';
import { groupEpisodesBySeason } from '../seasons';
import {
  ordinal,
  aniListDetails,
  aniListEntryLabel,
  aniListPlanLabel,
  buildAniListQuery,
  describeHistory,
  withProgress,
  withStatus,
} from '../anilist';

const media = { id: 1, format: 'TV', episodes: 12, year: 2011, title: { english: 'Madoka' } };
const match = (rest: Partial<AniListMatchResponse>): AniListMatchResponse => ({
  state: 'auto',
  partKey: 'tmdb-tv-1:1',
  media,
  ...rest,
});

describe('buildAniListQuery', () => {
  const item = { id: 'jf-1', tmdbId: 5, title: 'Harbour Lights', format: 'anime' };
  const season = (n: number, numbers: number[]) =>
    numbers.map((number) => ({ season: n, number, airDate: `200${n}-01-0${number}` }));
  const build = (episodes: object[]) =>
    buildAniListQuery(
      item as unknown as MediaItem,
      groupEpisodesBySeason(episodes as EpisodeItem[]),
      2,
      1
    );

  it('sends the seasons before only when all of their episodes are known', () => {
    expect(build([...season(1, [1, 2, 3]), ...season(2, [1])])).toMatchObject({
      episodes: [{ number: 1, airDate: '2002-01-01' }],
      before: [{ airDate: '2001-01-01', count: 3 }],
    });
    expect(build([...season(1, [1, 3]), ...season(2, [1])]).before).toEqual([]);
    expect(build(season(2, [1])).before).toEqual([]);
  });
});

describe('AniList history text', () => {
  const overview = { isOn: false, marked: 0, waiting: { episodes: 0, titles: 0 }, unsure: [] };

  it('says what happens in numbers once they are known', () => {
    const waiting = { ...overview, waiting: { episodes: 312, titles: 24 } };
    expect(describeHistory(null, false)).toBe('Marks what you have already watched');
    expect(describeHistory(overview, true)).toBe('Marks what you have already watched');
    expect(describeHistory(waiting, false)).toBe('Marks 312 episodes of 24 titles as watched');
    expect(describeHistory({ ...overview, marked: 1 }, true)).toBe('1 episode marked as watched');
  });
});

describe('AniList labels', () => {
  it('describes the entry', () => {
    expect(aniListDetails(media)).toEqual(['TV', 2011, '12 Episodes']);
    expect(aniListEntryLabel(match({ entry: { status: 'CURRENT', progress: 4 } }), false)).toBe(
      'Watching 4 / 12',
    );
    expect(aniListEntryLabel(match({ entry: null }), false)).toBe('Not on Your List');
  });

  it('names no episode for a movie, also when AniList did not say what it is', () => {
    const seen = { entry: { status: 'COMPLETED' as const, progress: 1 } };
    const movie = { ...media, format: 'MOVIE', episodes: 1 };
    const unknown = { ...media, format: null, episodes: null };
    expect(aniListDetails(movie)).toEqual(['Movie', 2011]);
    expect(aniListEntryLabel(match({ ...seen, media: movie }), false)).toBe('Completed');
    expect(aniListEntryLabel(match({ ...seen, media: unknown }), true)).toBe('Completed');
  });

  it('says what will happen', () => {
    expect(
      aniListPlanLabel(match({ entry: { status: 'COMPLETED', progress: 12 }, plan: null }), false),
    ).toBe('Already completed, nothing will change');
    expect(
      aniListPlanLabel(
        match({ entry: { status: 'CURRENT', progress: 4 }, plan: { progress: 5 } }),
        false,
      ),
    ).toBe('Episode 5 will be saved');
    expect(
      aniListPlanLabel(
        match({
          entry: { status: 'CURRENT', progress: 11 },
          plan: { progress: 12, status: 'COMPLETED' },
        }),
        false,
      ),
    ).toBe('Episode 12 will be saved and the show set to Completed');
    expect(
      aniListPlanLabel(match({ entry: null, plan: { progress: 1, status: 'CURRENT' } }), false),
    ).toBe('Episode 1 will be saved and the show set to Watching');
    expect(
      aniListPlanLabel(
        match({
          entry: { status: 'COMPLETED', progress: 12 },
          plan: { progress: 5, status: 'REPEATING' },
        }),
        false,
      ),
    ).toBe('Episode 5 will be saved and the show set to Rewatching');
    expect(
      aniListPlanLabel(match({ entry: null, plan: { progress: 1, status: 'COMPLETED' } }), true),
    ).toBe('Will be marked Completed');
  });

  it('keeps status and progress in step when one is changed by hand', () => {
    const at = (status: AniListEntry['status'], progress: number) => ({ status, progress });
    expect(withStatus(at('CURRENT', 4), 'COMPLETED', 12)).toEqual(at('COMPLETED', 12));
    expect(withStatus(at('COMPLETED', 12), 'REPEATING', 12)).toEqual(at('REPEATING', 0));
    expect(withStatus(at('COMPLETED', 12), 'PLANNING', 12)).toEqual(at('PLANNING', 0));
    expect(withStatus(at('CURRENT', 4), 'DROPPED', 12)).toEqual(at('DROPPED', 4));
    expect(withStatus(null, 'PLANNING', null)).toEqual(at('PLANNING', 0));
    expect(withProgress(at('PLANNING', 0), 1, 12)).toEqual(at('CURRENT', 1));
    expect(withProgress(at('COMPLETED', 12), 11, 12)).toEqual(at('CURRENT', 11));
    expect(withProgress(at('PAUSED', 4), 5, 12)).toEqual(at('PAUSED', 5));
    expect(withProgress(at('REPEATING', 11), 12, 12)).toEqual({ ...at('COMPLETED', 12), repeat: 1 });
    const third = { ...at('REPEATING', 4), repeat: 2 };
    expect(withStatus(third, 'COMPLETED', 12)).toEqual({ ...at('COMPLETED', 12), repeat: 3 });
    expect(withStatus(third, 'DROPPED', 12)).toEqual({ ...at('DROPPED', 4), repeat: 2 });
    expect([1, 2, 3, 4, 11, 22].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '22nd']);
    expect(withProgress(null, 3, null)).toEqual(at('CURRENT', 3));
  });
});
