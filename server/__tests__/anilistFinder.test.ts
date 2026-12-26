import { describe, expect, it, vi } from 'vitest';
import { AniListFinder, SeasonQuery } from '../services/anilistFinder.js';
import { AniListMedia } from '../services/anilistMatcher.js';
import { EntryPlace } from '../services/animeIds.js';

const media = (id: number, startDate: string | undefined, episodes: number | null, more = {}) =>
  ({
    id,
    format: 'TV',
    episodes,
    startDate,
    year: startDate ? Number(startDate.slice(0, 4)) : null,
    title: { english: `Entry ${id}` },
    ...more,
  }) as AniListMedia;

/** Weekly episodes from a day on. */
const weekly = (from: string, count: number, first = 1) =>
  Array.from({ length: count }, (_, i) => ({
    number: first + i,
    airDate: new Date(Date.parse(from) + i * 7 * 86_400_000).toISOString().slice(0, 10),
  }));

const query = (more: Partial<SeasonQuery>): SeasonQuery => ({
  title: 'Harbour Lights',
  titleKey: 'tv:1',
  isMovie: false,
  season: 2,
  episode: 1,
  firstEpisode: 1,
  episodes: [],
  before: [],
  ...more,
});

function setUp(entries: AniListMedia[], places: Record<number, EntryPlace[]> = {}) {
  const anilist = {
    getMedia: vi.fn(async () => entries),
    searchAnime: vi.fn(async (): Promise<AniListMedia[]> => []),
    getSequel: vi.fn(async (): Promise<{ media: AniListMedia; entry: null } | null> => null),
  };
  const ids = {
    findPlaces: async () => entries.map(({ id }) => ({ id, places: places[id] ?? [] })),
    findTitle: (id: number) => (id === 99 ? 'tv:2' : undefined),
  };
  const finder = new AniListFinder(anilist, ids);
  const find = async (more: Partial<SeasonQuery>) => {
    const { media: found, sure, parts } = await finder.find('', query(more));
    return { id: found?.id, sure, starts: parts?.map((p) => [p.media.id, p.startsAt]) };
  };
  return { anilist, find };
}

describe('AniListFinder', () => {
  it('is sure about a season that starts on the same day, with every part of it', async () => {
    const { find, anilist } = setUp([
      media(1, '2023-01-07', 12),
      media(2, '2024-01-06', 12),
      media(3, '2024-04-20', 12),
      media(4, '2024-01-20', 6, { format: 'SPECIAL' }),
    ]);
    const episodes = [...weekly('2024-01-06', 12), ...weekly('2024-04-20', 12, 13)];
    const starts = [
      [2, 1],
      [3, 13],
    ];
    expect(await find({ episodes })).toEqual({ id: 2, sure: true, starts });
    expect(await find({ episodes, episode: 14 })).toEqual({ id: 3, sure: true, starts });
    expect(anilist.searchAnime).not.toHaveBeenCalled();
  });

  it('asks when two entries start a season', async () => {
    const { find } = setUp([media(2, '2024-01-06', 12), media(3, '2024-01-06', 12)]);
    expect((await find({ episodes: weekly('2024-01-06', 12) })).sure).toBe(false);
  });

  it('knows a season that is not out yet by its place', async () => {
    const { find } = setUp([media(1, '2023-01-07', 12), media(2, undefined, null)], {
      1: [{ season: 1, offset: 0 }],
      2: [{ season: 2, offset: 0 }],
    });
    expect(await find({ episodes: [] })).toMatchObject({ id: 2, sure: true });
  });

  it('counts an episode 0 that is not in the season', async () => {
    const { find } = setUp([media(2, '2023-12-30', 13), media(3, '2024-04-20', 12)], {
      2: [{ season: 2, offset: 0 }],
      3: [{ season: 2, offset: 12 }],
    });
    const episodes = [...weekly('2024-01-06', 12), ...weekly('2024-04-20', 12, 13)];
    expect((await find({ episodes })).starts).toEqual([
      [2, 0],
      [3, 13],
    ]);
  });

  it('goes on with a long series that is one entry', async () => {
    const before = [{ airDate: '2004-10-05', count: 20 }];
    const episodes = weekly('2005-03-01', 21);
    const long = { id: 1, sure: true, starts: [[1, -19]] };
    expect(await setUp([media(1, '2004-10-05', 366)]).find({ episodes, before })).toEqual(long);
    expect(await setUp([media(1, '2004-10-05', null)]).find({ episodes, before })).toEqual(long);
    // Too short, or not known what came before
    expect(await setUp([media(1, '2004-10-05', 30)]).find({ episodes, before })).toMatchObject({
      sure: false,
    });
    expect(await setUp([media(1, '2004-10-05', 366)]).find({ episodes })).toMatchObject({
      sure: false,
    });
  });

  it('takes the sequel of the season before when the list is too old', async () => {
    const { find, anilist } = setUp([media(1, '2023-01-07', 12)], {
      1: [{ season: 1, offset: 0 }],
    });
    const episodes = weekly('2024-01-06', 12);
    anilist.getSequel.mockResolvedValue({ media: media(2, '2024-01-07', 12), entry: null });
    expect(await find({ episodes })).toMatchObject({ id: 2, sure: true });
    expect(anilist.getSequel).toHaveBeenCalledWith('', 1);
    anilist.getSequel.mockResolvedValue({ media: media(2, '2024-07-07', 12), entry: null });
    expect(await find({ episodes })).toMatchObject({ sure: false });
    // It belongs to another title
    anilist.getSequel.mockResolvedValue({ media: media(99, '2024-01-07', 12), entry: null });
    expect(await find({ episodes })).toMatchObject({ sure: false });
  });

  it('is sure about the only movie of a title', async () => {
    const movie = media(5, '2024-03-01', 1, { format: 'MOVIE' });
    const isMovie = { isMovie: true, season: 1 };
    expect(await setUp([movie]).find({ ...isMovie, year: 2024 })).toMatchObject({
      id: 5,
      sure: true,
    });
    expect((await setUp([movie]).find({ ...isMovie, year: 2019 })).sure).toBe(false);
  });
});
