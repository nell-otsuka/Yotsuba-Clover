import { describe, expect, it } from 'vitest';
import {
  classifySpecials,
  hasStandaloneSpecials,
} from '../services/specialsClassifier.js';

const regular = (season: number, number: number, airDate: string, durationMin = 24) => ({
  season,
  number,
  title: `Episode ${number}`,
  overview: '',
  durationMin,
  airDate,
  downloaded: false,
});

describe('classifySpecials', () => {
  it('drops unowned anime extras and keeps installed ones playable', () => {
    const extras = [
      { season: 0, number: 1, title: 'NCOP 1', durationMin: 2, downloaded: false },
      { season: 0, number: 2, title: 'NCED 2', durationMin: 2, downloaded: false },
      { season: 0, number: 3, title: 'Clean OP', durationMin: 2, downloaded: false },
      { season: 0, number: 4, title: 'Creditless Ending 1 (Ver. A)', durationMin: 2, downloaded: false },
      { season: 0, number: 5, title: 'PV 1', durationMin: 1, downloaded: false },
      { season: 0, number: 6, title: 'CM 2', durationMin: 1, downloaded: false },
      { season: 0, number: 7, title: 'BD Menu', durationMin: 1, downloaded: false },
      { season: 0, number: 8, title: 'Cast Interview', durationMin: 12, downloaded: false },
      { season: 0, number: 9, title: 'Short Spot', durationMin: 2, downloaded: false },
      { season: 0, number: 10, title: 'Web Preview', durationMin: 1, downloaded: false },
      { season: 0, number: 11, title: 'NCOP 1', durationMin: 2, downloaded: true },
    ];

    const result = classifySpecials(extras, { usualRuntimeMin: 24 });
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      season: 0,
      number: 11,
      downloaded: true,
      specialKind: 'special',
    });
    expect(hasStandaloneSpecials(classifySpecials(extras.slice(0, 10)))).toBe(false);
  });

  it('drops unowned live-action extras while keeping story specials', () => {
    const episodes = [
      regular(1, 1, '2024-01-01', 45),
      { season: 0, number: 1, title: 'Behind the Scenes: Pilot', durationMin: 15, downloaded: false },
      { season: 0, number: 2, title: 'Making-of the Finale', durationMin: 20, downloaded: false },
      { season: 0, number: 3, title: 'Deleted Scenes', durationMin: 8, downloaded: false },
      { season: 0, number: 4, title: 'Season 1 Featurette', durationMin: 10, downloaded: false },
      { season: 0, number: 5, title: 'Gag Reel', durationMin: 6, downloaded: false },
      { season: 0, number: 6, title: 'Audio Commentary', durationMin: 45, downloaded: false },
      { season: 0, number: 7, title: 'Inside the Episode 3', durationMin: 5, downloaded: false },
      { season: 0, number: 8, title: 'Opening Night', durationMin: 45, downloaded: false },
    ];

    const result = classifySpecials(episodes, { usualRuntimeMin: 45 });
    const specials = result.filter((ep) => ep.season === 0);
    expect(specials).toHaveLength(1);
    expect(specials[0]).toMatchObject({ number: 8, title: 'Opening Night', specialKind: 'special' });
  });

  it('excludes unowned theatrical movies via AniList hints and feature-film heuristic, keeping live-action specials', () => {
    const episodes = [
      regular(1, 1, '2024-01-01', 24),
      {
        season: 0,
        number: 1,
        title: 'Starlight Encore',
        airDate: '2024-06-15',
        durationMin: 95,
        downloaded: false,
      },
      {
        season: 0,
        number: 2,
        title: 'Another Tale',
        airDate: '2024-08-01',
        durationMin: 90,
        downloaded: false,
      },
      {
        season: 0,
        number: 3,
        title: 'Series: The Movie',
        airDate: '2025-01-10',
        durationMin: 92,
        downloaded: false,
      },
      {
        season: 0,
        number: 4,
        title: 'Series: The Movie',
        airDate: '2025-01-10',
        durationMin: 92,
        downloaded: true,
      },
    ];

    const classified = classifySpecials(episodes, {
      usualRuntimeMin: 24,
      movies: [
        { titles: ['Starlight Encore'], airDate: '2023-01-01' },
        { titles: ['Unrelated Title'], airDate: '2024-08-03' },
      ],
    });
    const specials = classified.filter((ep) => ep.season === 0);
    expect(specials).toHaveLength(1);
    expect(specials[0]).toMatchObject({ number: 4, downloaded: true, specialKind: 'movie' });

    // A 60-min live-action holiday/story special must never be classified as a movie
    const dramaSpecials = classifySpecials(
      [
        regular(1, 1, '2024-01-01', 45),
        { season: 0, number: 1, title: 'Winter Special', durationMin: 60, downloaded: false },
        { season: 0, number: 2, title: 'Gekijouban Story', durationMin: 65, downloaded: false },
      ],
      { usualRuntimeMin: 45 }
    ).filter((ep) => ep.season === 0);
    expect(dramaSpecials).toHaveLength(2);
    expect(dramaSpecials.map((ep) => ep.specialKind)).toEqual(['special', 'special']);
  });

  it('classifies OVAs and OADs separately from regular specials', () => {
    const result = classifySpecials([
      { season: 0, number: 1, title: 'Harbor Tale OVA', durationMin: 25, downloaded: false },
      { season: 0, number: 2, title: 'Bonus Chapter OAD', durationMin: 25, downloaded: false },
      { season: 0, number: 3, title: 'Side Story', durationMin: 24, downloaded: false },
    ]);
    expect(result.map((ep) => ep.specialKind)).toEqual(['ova', 'ova', 'special']);
  });

  it('places recaps in-season via airing hints, airDate interpolation, and fractional titles, and strips hint fields', () => {
    const episodes = [
      regular(1, 1, '2024-01-07'),
      regular(1, 5, '2024-02-04'),
      regular(1, 6, '2024-02-18'),
      regular(1, 12, '2024-03-31'),
      regular(2, 1, '2024-10-06'),
      regular(2, 6, '2024-11-10'),
      {
        season: 0,
        number: 1,
        title: 'Mid-season Recap',
        airsBeforeSeason: 1,
        airsBeforeEpisode: 6,
        downloaded: true,
      },
      {
        season: 0,
        number: 2,
        title: 'Before Premiere Digest',
        airsBeforeSeason: 2,
        airsBeforeEpisode: 1,
        downloaded: false,
      },
      {
        season: 0,
        number: 3,
        title: 'End of Season Summary',
        airsAfterSeason: 1,
        downloaded: false,
      },
      {
        season: 0,
        number: 4,
        title: 'Special Broadcast',
        overview: 'A recap of episodes 1 through 5.',
        airDate: '2024-02-11',
        downloaded: false,
      },
      {
        season: 0,
        number: 5,
        title: 'Ep. 5.5',
        airDate: '2024-11-15',
        downloaded: false,
      },
      {
        season: 0,
        number: 6,
        title: 'Season 1 Total Recap',
        airDate: '2024-07-01',
        downloaded: false,
      },
    ];

    const result = classifySpecials(episodes, { usualRuntimeMin: 24 });
    const byNum = (n: number) => result.find((ep) => ep.season === 0 && ep.number === n)!;

    expect(byNum(1)).toMatchObject({ specialKind: 'recap', displaySeason: 1, afterEpisode: 5 });
    expect('airsBeforeSeason' in byNum(1)).toBe(false);
    expect('airsBeforeEpisode' in byNum(1)).toBe(false);

    expect(byNum(2)).toMatchObject({ specialKind: 'recap', displaySeason: 2, afterEpisode: 0 });
    expect(byNum(3)).toMatchObject({ specialKind: 'recap', displaySeason: 1, afterEpisode: 12 });
    expect('airsAfterSeason' in byNum(3)).toBe(false);

    expect(byNum(4)).toMatchObject({ specialKind: 'recap', displaySeason: 1, afterEpisode: 5 });
    expect(byNum(5)).toMatchObject({ specialKind: 'recap', displaySeason: 2, afterEpisode: 6 });

    // Between-seasons compilation recap stays standalone in Season 0
    expect(byNum(6)).toMatchObject({ specialKind: 'recap' });
    expect(byNum(6).displaySeason).toBeUndefined();
    expect(byNum(6).afterEpisode).toBeUndefined();
  });

  it('places fractional .5 recaps into the sole regular season or by matching year', () => {
    const singleSeason = classifySpecials([
      regular(1, 1, '2023-01-01'),
      regular(1, 12, '2023-03-19'),
      { season: 0, number: 1, title: 'Episode 5.5', downloaded: false },
    ]);
    expect(singleSeason.find((ep) => ep.season === 0)).toMatchObject({
      specialKind: 'recap',
      displaySeason: 1,
      afterEpisode: 5,
    });

    const multiSeason = classifySpecials([
      regular(1, 1, '2022-01-01'),
      regular(1, 12, '2022-03-19'),
      regular(2, 1, '2024-01-01'),
      regular(2, 12, '2024-03-19'),
      { season: 0, number: 1, title: '5.5 Intermission', airDate: '2024-06-01', downloaded: false },
    ]);
    expect(multiSeason.find((ep) => ep.season === 0)).toMatchObject({
      specialKind: 'recap',
      displaySeason: 2,
      afterEpisode: 5,
    });
  });

  it('reports hasStandaloneSpecials false when only extras, movies, or in-season recaps exist', () => {
    const classified = classifySpecials(
      [
        regular(1, 1, '2024-01-01'),
        regular(1, 5, '2024-01-29'),
        { season: 0, number: 1, title: 'NCOP 1', durationMin: 2, downloaded: false },
        { season: 0, number: 2, title: 'Series: The Movie', durationMin: 95, downloaded: false },
        { season: 0, number: 3, title: 'Episode 5.5', airDate: '2024-02-02', downloaded: false },
      ],
      { usualRuntimeMin: 24 }
    );
    expect(hasStandaloneSpecials(classified)).toBe(false);

    const withOva = classifySpecials([
      regular(1, 1, '2024-01-01'),
      { season: 0, number: 1, title: 'Bonus OVA', durationMin: 24, downloaded: false },
    ]);
    expect(hasStandaloneSpecials(withOva)).toBe(true);
  });

  it('drops Seerr-style unknown-runtime movies and keeps non-movie phrases', () => {
    const result = classifySpecials(
      [
        regular(1, 1, '2024-01-01', 24),
        { season: 0, number: 1, title: 'Harbor Tale: The Movie', durationMin: 0, downloaded: false },
        { season: 0, number: 2, title: 'Harbor Tale Movie Part II', durationMin: 0, downloaded: false },
        { season: 0, number: 3, title: 'Harbor Tale Movie', durationMin: 0, downloaded: false },
        { season: 0, number: 4, title: 'Home Movie', durationMin: 0, downloaded: false },
        { season: 0, number: 5, title: 'Movie Night', durationMin: 24, downloaded: false },
        { season: 0, number: 6, title: 'Harbor Tale: The Movie', durationMin: 22, downloaded: false },
      ],
      { usualRuntimeMin: 24 }
    ).filter((ep) => ep.season === 0);

    expect(result.map((ep) => ep.number)).toEqual([4, 5, 6]);
  });

  it('supports boundary-safe prefix/suffix movie title matching and matchByTitle hints', () => {
    const result = classifySpecials(
      [
        regular(1, 1, '2024-01-01', 45),
        {
          season: 0,
          number: 1,
          title: 'Starlight Harbor: Echoes of Dawn',
          airDate: '2024-06-01',
          durationMin: 0,
          downloaded: false,
        },
        {
          season: 0,
          number: 2,
          title: 'Holiday Broadcast',
          airDate: '2024-09-10',
          durationMin: 0,
          downloaded: false,
        },
      ],
      {
        usualRuntimeMin: 45,
        movies: [
          { titles: ['Echoes of Dawn'], airDate: '2020-01-01', matchByTitle: true },
          { titles: ['Unrelated Feature'], airDate: '2024-09-10', matchByTitle: true },
        ],
      }
    ).filter((ep) => ep.season === 0);

    expect(result.map((ep) => ep.number)).toEqual([2]);
  });

  it('prefers closest-day match over neighboring specials and skips OVA episodes for date-only hints', () => {
    const result = classifySpecials(
      [
        regular(1, 1, '2015-01-01', 24),
        {
          season: 0,
          number: 1,
          title: 'Harbor Film I: Iron',
          airDate: '2016-01-08',
          durationMin: 0,
          downloaded: false,
        },
        {
          season: 0,
          number: 2,
          title: 'Side Short One',
          airDate: '2016-01-09',
          durationMin: 0,
          downloaded: false,
        },
        {
          season: 0,
          number: 3,
          title: 'Bonus OVA Episode',
          airDate: '2017-05-01',
          durationMin: 0,
          downloaded: false,
        },
      ],
      {
        usualRuntimeMin: 24,
        movies: [
          { titles: ['Harbor Film I: Red'], airDate: '2016-01-08' },
          { titles: ['Unrelated Film'], airDate: '2017-05-02' },
        ],
      }
    ).filter((ep) => ep.season === 0);

    expect(result.map((ep) => ep.number)).toEqual([2, 3]);
  });
});
