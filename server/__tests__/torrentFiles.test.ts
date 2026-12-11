import { describe, expect, it } from 'vitest';
import { ArrTitles, ParsedRelease } from '../services/downloads/arrTitles.js';
import { matchFiles } from '../services/downloads/torrentFiles.js';
import { createInfo, createRelease } from './helpers/downloads.js';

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
});
