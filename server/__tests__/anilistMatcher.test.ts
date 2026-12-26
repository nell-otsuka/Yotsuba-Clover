import { describe, expect, it } from 'vitest';
import { AniListMedia, normalizeTitle, pickAniListMatch } from '../services/anilistMatcher.js';

const madokaTv: AniListMedia = {
  id: 9756,
  format: 'TV',
  episodes: 12,
  year: 2011,
  title: { romaji: 'Mahou Shoujo Madoka☆Magica', english: 'Puella Magi Madoka Magica' },
  synonyms: ['Madoka Magica'],
};
const rebellion: AniListMedia = {
  id: 11977,
  format: 'MOVIE',
  episodes: 1,
  year: 2013,
  title: {
    romaji: 'Gekijouban Mahou Shoujo Madoka☆Magica: Hangyaku no Monogatari',
    english: 'Puella Magi Madoka Magica the Movie Part III: Rebellion',
  },
};
const recap: AniListMedia = {
  id: 11979,
  format: 'MOVIE',
  episodes: 1,
  year: 2012,
  title: { english: 'Puella Magi Madoka Magica the Movie Part I: Beginnings' },
};

const series = { title: 'Puella Magi Madoka Magica', year: 2011, isMovie: false, season: 1 };

describe('pickAniListMatch', () => {
  it('is sure about an exact series match', () => {
    const result = pickAniListMatch(series, [rebellion, madokaTv, recap]);
    expect(result).toEqual({ media: madokaTv, sure: true });
  });

  it('is sure about an exact movie match and never picks the series for a movie', () => {
    const result = pickAniListMatch(
      {
        title: 'Puella Magi Madoka Magica the Movie Part III: Rebellion',
        year: 2013,
        isMovie: true,
        season: 1,
      },
      [madokaTv, rebellion],
    );
    expect(result).toEqual({ media: rebellion, sure: true });
  });

  it('is unsure when the year is different', () => {
    expect(pickAniListMatch({ ...series, year: 2019 }, [madokaTv]).sure).toBe(false);
  });

  it('is unsure when the kind is different', () => {
    expect(pickAniListMatch({ ...series, isMovie: true }, [madokaTv]).sure).toBe(false);
  });

  it('is sure about a later season that is named, however it is written', () => {
    const query = { title: 'Harbour Lights', year: 2025, isMovie: false, season: 4 };
    const named = (english: string) => ({ ...madokaTv, year: 2025, title: { english }, synonyms: [] });
    for (const name of ['Harbour Lights△ SEASON 4', 'Harbour Lights 4th Season', 'Harbour Lights IV']) {
      expect(pickAniListMatch(query, [named(name)]).sure).toBe(true);
    }
    expect(pickAniListMatch(query, [named('Harbour Lights')]).sure).toBe(false);
    expect(pickAniListMatch(query, [named('Harbour Lights Mini Anime Season 4')]).sure).toBe(false);
    expect(pickAniListMatch({ ...query, year: 2024 }, [named('Harbour Lights IV')]).sure).toBe(false);
    const original = { ...query, title: 'Other', originalTitle: '港の灯り' };
    expect(pickAniListMatch(original, [named('港の灯り 第4期')]).sure).toBe(true);
  });

  it('suggests the entry of the season itself, never the one of the first season', () => {
    const first = { ...madokaTv, title: { english: 'Harbour Lights' }, synonyms: [], year: 2024 };
    const second = { ...first, id: 2, year: 2025, title: { english: 'Harbour Lights Season 2' } };
    const sideStory = { ...first, id: 3, year: 2025, title: { english: 'Harbour Lights: Tides' } };
    const query = { title: 'Harbour Lights', year: 2025, isMovie: false, season: 2 };
    expect(pickAniListMatch(query, [first, sideStory, second])).toEqual({
      media: second,
      sure: true,
    });
    expect(pickAniListMatch(query, [first]).media).toBeNull();
    // Both seasons in one year
    const sameYear = { ...second, year: 2024, title: { english: 'Harbour Lights II' } };
    expect(pickAniListMatch({ ...query, year: 2024 }, [first, sameYear]).media).toEqual(sameYear);
  });

  it('is unsure when only part of the name matches', () => {
    expect(
      pickAniListMatch({ title: 'Madoka', year: 2011, isMovie: false, season: 1 }, [madokaTv]).sure,
    ).toBe(false);
  });

  it('is unsure when two results fit equally well', () => {
    const twin = { ...madokaTv, id: 1 };
    expect(pickAniListMatch(series, [madokaTv, twin]).sure).toBe(false);
  });

  it('matches the original title and synonyms', () => {
    expect(
      pickAniListMatch(
        {
          title: 'Some Local Name',
          originalTitle: 'Madoka Magica',
          year: 2011,
          isMovie: false,
          season: 1,
        },
        [madokaTv],
      ).sure,
    ).toBe(true);
  });

  it('has nothing to offer without results', () => {
    expect(pickAniListMatch(series, [])).toEqual({ media: null, sure: false });
  });

  it('ignores punctuation and case in names', () => {
    expect(normalizeTitle('Mahou Shoujo Madoka☆Magica')).toBe(
      normalizeTitle('mahou shoujo madoka magica'),
    );
  });

  it('never auto-matches Season 0 Specials to Season 1 TV', () => {
    expect(pickAniListMatch({ ...series, season: 0 }, [madokaTv]).media).toBeNull();
  });

  it('rejects punctuation-only titles that normalize to empty strings', () => {
    expect(
      pickAniListMatch({ title: '!!!', originalTitle: '...', year: 2011, isMovie: false, season: 1 }, [madokaTv]),
    ).toEqual({ media: null, sure: false });
  });

  it('accepts OVA and SPECIAL as valid series formats', () => {
    const ova: AniListMedia = { ...madokaTv, id: 500, format: 'OVA', year: 2012 };
    const special: AniListMedia = { ...madokaTv, id: 501, format: 'SPECIAL', year: 2013 };
    expect(pickAniListMatch({ ...series, year: 2012 }, [ova]).sure).toBe(true);
    expect(pickAniListMatch({ ...series, year: 2013 }, [special]).sure).toBe(true);
  });
});
