import { describe, expect, it } from 'vitest';
import { ArrTitles, ParsedRelease } from '../services/downloads/arrTitles.js';
import { matchFiles } from '../services/downloads/torrentFiles.js';
import { createInfo, createRelease, createSplitSeries } from './helpers/downloads.js';

const MB = 1024 ** 2;
const file = (index: number, name: string, size = 300 * MB) => ({
  index,
  name,
  size,
  progress: 0,
  priority: 1,
});
/** Sonarr often cannot read the names of single files. */
const titles = { parse: async () => ({}) as ParsedRelease } as unknown as ArrTitles;
const match = (names: string[], season: number | null, change = {}, info = createInfo()) =>
  matchFiles(
    names.map((name, i) => file(i, name)),
    {
      info,
      season,
      episodeIds: new Set(info.episodes.filter((e) => e.seasonNumber === season).map((e) => e.id)),
      release: createRelease(change),
    },
    titles
  );

describe('matchFiles', () => {
  it('takes the episodes with their subtitles and leaves the extras', async () => {
    const { files, subtitleIndexes } = await match(
      [
        'R/[G] Bakemonogatari - 01.mkv',
        'R/[G] Bakemonogatari - 01.srt',
        'R/[G] Bakemonogatari - 02.mkv',
        'R/Extras/[G] Bakemonogatari - 03.mkv',
        'R/[G] Bakemonogatari - NCOP 01.mkv',
        'R/cover.jpg',
      ],
      1
    );
    expect(files.map((f) => [f.index, f.episodes])).toEqual([[0, [1]], [2, [2]]]);
    expect(subtitleIndexes).toEqual([1]);
  });

  it('takes one season out of a collection', async () => {
    const { files } = await match(
      ['R/[G] Bakemonogatari - 01.mkv', 'R/[G] Nisemonogatari - 01.mkv', 'R/[G] Nisemonogatari - 02.mkv'],
      2,
      { title: 'Bakemonogatari + Nisemonogatari', seasons: [1, 2] }
    );
    expect(files.map((f) => f.path)).toEqual(['R/[G] Nisemonogatari - 01.mkv', 'R/[G] Nisemonogatari - 02.mkv']);
  });

  it('puts the files of a second half after the first half, all of them or none', async () => {
    const read = async (names: string[], title: string) => {
      const release = { title, seasons: [2], confirmed: true };
      const { files } = await match(names, 2, release, createSplitSeries());
      return files.flatMap((f) => f.episodes);
    };
    const count = (from: number, to: number) =>
      Array.from({ length: to - from + 1 }, (_, i) => from + i);
    const list = (from: number, to: number, folder = 'R') =>
      count(from, to).map((n) => `${folder}/Paper Fox - ${String(n).padStart(2, '0')}.mkv`);
    const pack = '[G] Paper Fox Season 2 Part 2 (BD 1080p)';

    expect(await read(list(1, 13), pack)).toEqual(count(12, 24));
    expect(await read(list(12, 24), pack)).toEqual(count(12, 24));
    expect(await read(list(1, 11), '[G] Paper Fox Season 2 Part 1 (BD)')).toEqual(count(1, 11));
    expect(await read(list(1, 24), '[G] Paper Fox Season 2 (BD)')).toEqual(count(1, 24));
    const both = [...list(1, 11, 'R/Part 1'), ...list(1, 13, 'R/Part 2')];
    expect(await read(both, '[G] Paper Fox Season 2 Part 1 + Part 2')).toEqual(count(1, 24));
  });

  it('notices that a release holds another season than its name says', async () => {
    const { files, contains } = await match(['R/[G] Nisemonogatari - 01.mkv'], 1);
    expect(files).toEqual([]);
    expect(contains).toBe('Season 2');
  });

  it('keeps the bigger one of two versions', async () => {
    const info = createInfo();
    const { files } = await matchFiles(
      [file(0, 'R/Bakemonogatari - 01.mkv', 200 * MB), file(1, 'R/Bakemonogatari - 01v2.mkv', 400 * MB)],
      { info, season: 1, episodeIds: new Set([1001]), release: createRelease() },
      titles
    );
    expect(files.map((f) => f.index)).toEqual([1]);
  });

  it('takes the movie and not the short videos next to it', async () => {
    const info = createInfo({ source: 'radarr', episodes: [], names: [{ title: 'Alien', season: null }], year: 1979 });
    const { files, subtitleIndexes } = await matchFiles(
      [file(0, 'A/clip.mkv', 20 * MB), file(1, 'A/Alien.1979.mkv', 900 * MB), file(2, 'A/Subs/English.srt', 1)],
      { info, season: null, episodeIds: new Set(), release: createRelease({ seasons: [] }) },
      titles
    );
    expect(files.map((f) => f.index)).toEqual([1]);
    expect(subtitleIndexes).toEqual([2]);
  });

  it('rejects files from a different-year reboot so wrong shows are not imported', async () => {
    const info = createInfo({
      title: 'The Twilight Zone',
      year: 1959,
      names: [{ title: 'The Twilight Zone', season: null }],
      episodes: [
        { id: 101, seasonNumber: 1, episodeNumber: 1, airDate: '1959-10-02', hasFile: false, episodeFileId: 0 },
        { id: 102, seasonNumber: 1, episodeNumber: 2, airDate: '1959-10-09', hasFile: false, episodeFileId: 0 },
      ],
    });
    const { files } = await match(
      [
        'The.Twilight.Zone.2019.S01/The.Twilight.Zone.2019.S01E01.The.Comedian.1080p.mkv',
        'The.Twilight.Zone.2019.S01/The.Twilight.Zone.2019.S01E02.Nightmare.1080p.mkv',
      ],
      1,
      { title: 'The Twilight Zone S01', seasons: [1], confirmed: true },
      info
    );
    expect(files).toEqual([]);
  });

  it('keeps videos whose titles contain extra-like words while filtering real extras', async () => {
    const info = createInfo({
      source: 'radarr',
      title: 'The Menu',
      year: 2022,
      names: [{ title: 'The Menu', season: null }],
      episodes: [],
    });
    const { files } = await matchFiles(
      [
        file(0, 'The.Menu.2022.1080p/The.Menu.2022.1080p.mkv', 900 * MB),
        file(1, 'The.Menu.2022.1080p/The.Menu.2022.Trailer.mkv', 50 * MB),
        file(2, 'The.Menu.2022.1080p/Extras/The.Menu.2022.Interview.mkv', 100 * MB),
      ],
      { info, season: null, episodeIds: new Set(), release: createRelease({ seasons: [] }) },
      titles
    );
    expect(files.map((f) => f.index)).toEqual([0]);
  });

  it('verifies single-file movie title/year and accepts short films above 25 MB', async () => {
    const info = createInfo({
      source: 'radarr',
      title: 'Alien',
      year: 1979,
      names: [{ title: 'Alien', season: null }],
      episodes: [],
    });
    const wrongYear = await matchFiles(
      [file(0, 'A/Alien.2024.1080p.mkv', 900 * MB)],
      { info, season: null, episodeIds: new Set(), release: createRelease({ seasons: [] }) },
      titles
    );
    expect(wrongYear.files).toEqual([]);
    expect(wrongYear.contains).toBe('a different movie');

    const wrongTitle = await matchFiles(
      [file(0, 'A/Predator.1987.1080p.mkv', 900 * MB)],
      { info, season: null, episodeIds: new Set(), release: createRelease({ seasons: [] }) },
      titles
    );
    expect(wrongTitle.files).toEqual([]);

    const shortInfo = createInfo({
      source: 'radarr',
      title: 'Short Film',
      year: 2024,
      names: [{ title: 'Short Film', season: null }],
      episodes: [],
    });
    const shortFilm = await matchFiles(
      [file(0, 'Short.Film.2024.1080p.mkv', 60 * MB)],
      { info: shortInfo, season: null, episodeIds: new Set(), release: createRelease({ seasons: [] }) },
      titles
    );
    expect(shortFilm.files.map((f) => f.index)).toEqual([0]);

    const discStream = await matchFiles(
      [file(0, 'BDMV/STREAM/00001.m2ts', 2000 * MB)],
      { info, season: null, episodeIds: new Set(), release: createRelease({ seasons: [] }) },
      titles
    );
    expect(discStream.files.map((f) => f.index)).toEqual([0]);
  });

  it('does not let a smaller per-episode multi-episode file overwrite a larger single-episode file', async () => {
    const info = createInfo();
    const parseMulti = {
      parse: async (_src: string, name: string) => {
        if (name.includes('E01E02')) {
          return {
            series: { id: 7 },
            episodes: [
              { id: 1001, seasonNumber: 1, episodeNumber: 1 },
              { id: 1002, seasonNumber: 1, episodeNumber: 2 },
            ],
          };
        }
        if (name.includes('E01')) {
          return { series: { id: 7 }, episodes: [{ id: 1001, seasonNumber: 1, episodeNumber: 1 }] };
        }
        return { series: { id: 7 }, episodes: [{ id: 1002, seasonNumber: 1, episodeNumber: 2 }] };
      },
    } as unknown as ArrTitles;

    const { files } = await matchFiles(
      [
        file(0, 'R/Monogatari.S01E01.mkv', 250 * MB),
        file(1, 'R/Monogatari.S01E02.mkv', 900 * MB),
        file(2, 'R/Monogatari.S01E01E02.mkv', 700 * MB),
      ],
      { info, season: 1, episodeIds: new Set([1001, 1002]), release: createRelease() },
      parseMulti
    );
    expect(files.map((f) => f.index).sort()).toEqual([1, 2]);
  });

  it('avoids short-stem subtitle false matches across episodes and folders', async () => {
    const info = createInfo();
    const { files, subtitleIndexes } = await matchFiles(
      [
        file(0, 'R/S01/01.mkv', 300 * MB),
        file(1, 'R/S01/01.en.srt', 1),
        file(2, 'R/S01/010.srt', 1),
        file(3, 'R/S01/S02E01.srt', 1),
        file(4, 'R/S02/01.srt', 1),
        file(5, 'R/S01/Subs/01/English.srt', 1),
      ],
      { info, season: 1, episodeIds: new Set([1001]), release: createRelease() },
      titles
    );
    expect(files.map((f) => f.index)).toEqual([0]);
    expect(subtitleIndexes).toEqual([1, 5]);
  });

  it.each([
    ['Blade Runner 2049', 2017, 'Blade.Runner.2049.1080p.BluRay.mkv', 'Blade.Runner.2049.2025.1080p.mkv'],
    ['1917', 2019, '1917.1080p.BluRay.mkv', '1917.2024.1080p.mkv'],
    ['2001: A Space Odyssey', 1968, '2001.A.Space.Odyssey.1080p.mkv', '2001.A.Space.Odyssey.2020.1080p.mkv'],
    ['Wonder Woman 1984', 2020, 'Wonder.Woman.1984.1080p.WEB-DL.mkv', 'Wonder.Woman.1984.2024.1080p.mkv'],
  ])('matches year-titled movie file for %s when filename omits release year', async (title, year, validFile, wrongYearFile) => {
    const info = createInfo({
      source: 'radarr',
      title,
      year,
      names: [{ title, season: null }],
      episodes: [],
    });

    const ok = await matchFiles(
      [file(0, `R/${validFile}`, 900 * MB)],
      { info, season: null, episodeIds: new Set(), release: createRelease({ seasons: [] }) },
      titles
    );
    expect(ok.files.map((f) => f.index)).toEqual([0]);

    const rejected = await matchFiles(
      [file(0, `R/${wrongYearFile}`, 900 * MB)],
      { info, season: null, episodeIds: new Set(), release: createRelease({ seasons: [] }) },
      titles
    );
    expect(rejected.files).toEqual([]);
  });
});
