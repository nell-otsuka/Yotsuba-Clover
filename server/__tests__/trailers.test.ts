import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AnimeEntry,
  checkVideo,
  listSeasonDays,
  pickEntries,
  readNamedSeason,
  seasonOfUpload,
  sortVideos,
} from '../services/trailers.js';

const entry = (romaji: string, day: string, format = 'TV'): AnimeEntry => {
  const [year, month, date] = day.split('-').map(Number);
  return {
    idMal: null,
    format,
    title: { romaji, english: null, native: null },
    startDate: { year: year || null, month: month || null, day: date || null },
    trailer: null,
  };
};

describe('trailers', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('puts trailers before teasers and dubs last, and leaves out the rest', () => {
    const video = (name: string, type: string, site = 'YouTube') => ({ name, type, site });
    const names = sortVideos([
      video('First Look', 'Teaser'),
      video('English Trailer [Dubbed]', 'Trailer'),
      video('A Scene', 'Clip'),
      video('Trailer 1', 'Trailer'),
      video('Elsewhere', 'Trailer', 'Vimeo'),
    ]).map((v) => v.name);
    expect(names).toEqual(['Trailer 1', 'English Trailer [Dubbed]', 'First Look']);
  });

  it('finds every season of a series, but not its extras or other shows', () => {
    const found = pickEntries(
      [
        entry('Harbour Lights Season 3 Part 2', '2027-4-0'),
        entry('Harbour Lights 2nd Season', '2025-1-10'),
        entry('Harbour Lights', '2023-10-22'),
        entry('Tiny Harbour', '2023-10-21', 'ONA'),
        entry('Harbour Lights Movie', '2025-1-10', 'MOVIE'),
        entry('Harbour Lights Cooking', '2024-5-1'),
        entry('Faraway Harbour', '2001-4-1'),
      ],
      {
        mediaType: 'tv',
        names: ['Harbour Lights'],
        startDates: ['2023-10-22', '2025-01-11'],
      }
    );
    expect(found.map((e) => e.title.romaji)).toEqual([
      'Harbour Lights',
      'Harbour Lights 2nd Season',
      'Harbour Lights Season 3 Part 2',
    ]);
  });

  it('takes the entry of a movie by its name and day', () => {
    const found = pickEntries(
      [
        entry('Harbour Lights the Movie', '2026-12-11', 'MOVIE'),
        entry('Harbour Lights', '2026-12-11', 'TV'),
        entry('Another Film', '2026-12-11', 'MOVIE'),
      ],
      { mediaType: 'movie', names: ['Harbour Lights the Movie'], startDates: ['2026-12-11'] }
    );
    expect(found).toHaveLength(1);
  });

  describe('the season of a trailer', () => {
    const seasons = listSeasonDays([
      { season: 0, airDate: '2024-06-01' },
      { season: 1, airDate: '2023-10-01' },
      { season: 1, airDate: '2024-03-20' },
      { season: 2, airDate: '2026-01-10' },
      { season: 2, airDate: '2026-03-28' },
    ]);

    it('comes from the title when it says one', () => {
      const read = (name: string) => readNamedSeason(name, seasons);
      expect(read('Harbour Lights Season 2 Part 2 Trailer')).toBe(2);
      expect(read('Harbour Lights 2nd Season PV')).toBe(2);
      expect(read('『灯』第２期 本PV')).toBe(2);
      expect(read('Harbour Lights The Final Season PV')).toBe(2);
      expect(read('Harbour Lights S3 Announcement')).toBe(3);
      expect(read('Harbour Lights PV 第2弾')).toBeUndefined();
      expect(read('Harbour Lights Season 12')).toBeUndefined();
    });

    it('comes from the upload day only when that is clear', () => {
      expect(seasonOfUpload('2022-01-01', seasons)).toBe(1);
      expect(seasonOfUpload('2023-12-01', seasons)).toBe(1);
      expect(seasonOfUpload('2025-11-01', seasons)).toBe(2);
      expect(seasonOfUpload('2024-06-01', seasons)).toBeUndefined();
      expect(seasonOfUpload('2030-01-01', seasons)).toBeUndefined();
    });
  });

  describe('checkVideo', () => {
    const answer = (status: number, playability: string) =>
      vi.stubGlobal('fetch', async (url: string) =>
        url.includes('/oembed')
          ? new Response(JSON.stringify({ title: 'The Real Title' }), { status })
          : new Response(`previewPlayabilityStatus\\":{\\"status\\":\\"${playability}\\"`)
      );

    it('gives the real title of a video that plays', async () => {
      answer(200, 'OK');
      expect(await checkVideo('abc', 'Trailer')).toEqual({ key: 'abc', name: 'The Real Title' });
    });

    it('leaves out blocked and removed videos', async () => {
      answer(200, 'UNPLAYABLE');
      expect(await checkVideo('abc', 'Trailer')).toBeNull();
      answer(404, 'OK');
      expect(await checkVideo('abc', 'Trailer')).toBeNull();
    });

    it('keeps a video when YouTube cannot be asked', async () => {
      vi.stubGlobal('fetch', async () => {
        throw new Error('offline');
      });
      expect(await checkVideo('abc', 'Trailer')).toEqual({ key: 'abc', name: 'Trailer' });
    });
  });
});
