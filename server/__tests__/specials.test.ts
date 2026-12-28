import { describe, expect, it } from 'vitest';
import { ArrEpisode, TitleInfo } from '../services/downloads/arrTitles.js';
import { readRelease } from '../services/downloads/releaseReader.js';
import { buildSpecialQueries } from '../services/downloads/releaseSearch.js';
import { describeSpecial, findSpecialEntry, shortName } from '../services/downloads/specials.js';
import { AnimeName } from '../services/downloads/titleNames.js';
import { matchFiles } from '../services/downloads/torrentFiles.js';

const episode = (season: number, number: number, title: string, airDate: string): ArrEpisode => ({
  id: season * 100 + number,
  seasonNumber: season,
  episodeNumber: number,
  title,
  airDate,
  airDateUtc: `${airDate}T00:00:00Z`,
  hasFile: false,
  episodeFileId: 0,
});

const info: TitleInfo = {
  source: 'sonarr',
  title: 'Harbour Lights',
  year: 2013,
  anime: true,
  inOwnLanguage: false,
  subtitleLanguage: 'en',
  names: [
    { title: 'Harbour Lights', season: null },
    { title: 'Minato no Hikari', season: null },
  ],
  searchNames: ['Harbour Lights', 'Minato no Hikari'],
  arrId: 1,
  added: false,
  episodes: [
    episode(1, 1, 'A Lamp', '2013-04-07'),
    episode(1, 2, 'A Boat', '2013-04-14'),
    episode(0, 1, 'The Cartographer', '2013-12-09'),
    episode(0, 2, 'Lost Letters (1)', '2014-12-09'),
    episode(0, 3, 'Lost Letters (2)', '2015-04-09'),
    episode(0, 4, 'OVA 4', '2016-01-01'),
    episode(0, 5, 'Special 5', '2017-06-01'),
  ],
};

const entry = (over: Partial<AnimeName>): AnimeName => ({
  id: 1,
  format: 'OVA',
  episodes: 1,
  titles: ['Minato no Hikari: Chizu Shi'],
  startDate: '2013-12-09',
  endDate: '2013-12-09',
  ...over,
});
const entries = [
  entry({}),
  entry({
    id: 2,
    episodes: 2,
    titles: ['Minato no Hikari: Ushinawareta Tegami'],
    startDate: '2014-12-09',
    endDate: '2015-04-09',
  }),
];

const special = (number: number) => describeSpecial(info, number, entries)!;
const read = (title: string, number: number) => {
  const release = readRelease(
    { title, indexer: 'x', size: 1024 ** 3, guid: title, categories: [], seeders: 0 },
    {},
    info,
    [special(number)]
  );
  return release && { sure: release.confirmed, pack: release.packSize !== undefined };
};
const SURE = { sure: true, pack: false };

describe('specials', () => {
  it('knows a special by its own name, in every language', () => {
    expect(read('[Grp] Harbour Lights - The Cartographer (BD 1080p)', 1)).toEqual(SURE);
    expect(read('[Grp] Minato no Hikari - Chizu Shi [1080p]', 1)).toEqual(SURE);
    expect(read('[Grp] Harbour Lights - The Cartographer (BD 1080p)', 2)).toBeNull();
    expect(read('Harbour.Lights.S00E01.1080p.WEB-DL-Grp', 1)).toEqual(SURE);
    expect(read('Harbour.Lights.S00E01.1080p.WEB-DL-Grp', 2)).toBeNull();
  });

  it('has a short name to look it up with', () => {
    expect(shortName('Lost Letters II: The Harbour (1)', info)).toBe('Lost Letters');
    expect(shortName('Harbour Lights OVA 2', info)).toBeUndefined();
    expect(shortName('Special 5', info)).toBeUndefined();
  });

  it('tells specials with a shared name apart by their part', () => {
    expect(read('Harbour Lights Lost Letters Part 2 [1080p]', 3)).toEqual(SURE);
    expect(read('Harbour Lights Lost Letters Part 2 [1080p]', 2)).toBeNull();
    expect(read('[Grp] Minato no Hikari Ushinawareta Tegami - 02 [720p]', 3)).toEqual(SURE);
    expect(read('Harbour Lights - Lost Letters [1080p]', 3)).toEqual({ sure: true, pack: true });
  });

  it('is only sure about a bare number when the special has the same one', () => {
    expect(read('Harbour Lights OVA 4 [1080p]', 4)).toEqual(SURE);
    expect(read('Harbour Lights OVA 3 [1080p]', 4)).toBeNull();
    expect(read('Harbour Lights OVA 3 [1080p]', 3)).toBeNull();
    expect(read('Harbour Lights OVA [1080p]', 3)).toEqual({ sure: false, pack: false });
    expect(read('Harbour Lights S01 + OVAs [BD 1080p]', 3)).toEqual({ sure: false, pack: true });
  });

  it('leaves out episodes, openings, menus, trailers and other series', () => {
    expect(read('Harbour Lights S01E02 [1080p]', 1)).toBeNull();
    expect(read('Harbour Lights S01 [1080p]', 1)).toBeNull();
    expect(read('Harbour Lights NCOP The Cartographer', 1)).toBeNull();
    expect(read('Harbour Lights Specials Menu', 4)).toBeNull();
    expect(read('Harbour Lights OVA 4 Trailer', 4)).toBeNull();
    expect(read('Other Show OVA 4 [1080p]', 4)).toBeNull();
  });

  it('searches by the names of the special and by what it is', () => {
    expect(buildSpecialQueries(info, [special(1)])).toEqual([
      'Harbour Lights The Cartographer',
      'Minato no Hikari Chizu Shi',
      'Harbour Lights OVA',
      'Minato no Hikari OVA',
      'Minato no Hikari S00E01',
    ]);
  });

  describe('files', () => {
    const find = async (number: number, title: string, names: string[], confirmed = true) => {
      const files = names.map((name, index) => ({
        index,
        name,
        size: (index + 1) * 200 * 1024 ** 2,
        progress: 0,
        priority: 1,
      }));
      const { files: found } = await matchFiles(
        files as never,
        {
          info,
          season: 0,
          episodeIds: new Set([number]),
          specials: [special(number)],
          release: { title, seasons: [0], confirmed },
        },
        { parse: async () => ({}) }
      );
      return found.map((f) => [f.path, f.episodeIds, f.episodes]);
    };

    it('reads which specials a release holds, and prefers those it surely has', () => {
      const held = (title: string) => {
        const result = { title, indexer: 'x', size: 1, guid: title, categories: [], seeders: 0 };
        const release = readRelease(result, {}, info, [1, 2, 3].map(special));
        return release && [release.episodes, release.confirmed];
      };
      expect(held('Harbour Lights - Lost Letters 1080p')).toEqual([[2, 3], true]);
      expect(held('Harbour Lights - The Cartographer 1080p')).toEqual([[1], true]);
      expect(held('Harbour Lights - 05 1080p')).toBeNull();
    });

    it('gives a file to nobody when it could be several of them', async () => {
      const [file] = ['OVA/Harbour Lights OVA.mkv'].map((name, index) => ({ index, name, size: 1 }));
      const { files: found, unknown } = await matchFiles(
        [file] as never,
        {
          info,
          season: 0,
          episodeIds: new Set(),
          specials: [special(1), special(3)],
          release: { title: 'Harbour Lights OVA', seasons: [0], confirmed: true },
        },
        { parse: async () => ({}) }
      );
      expect(found).toEqual([]);
      expect(unknown).toEqual([file]);
    });

    it('takes the right one out of a pack', async () => {
      const pack = [
        'Pack/Harbour Lights - 01.mkv',
        'Pack/Specials/Harbour Lights - The Cartographer.mkv',
        'Pack/Specials/Lost Letters - 01.mkv',
        'Pack/Specials/Lost Letters - 02.mkv',
        'Pack/NC/NCOP - The Cartographer.mkv',
      ];
      expect(await find(1, 'Pack', pack)).toEqual([[pack[1], [1], [1]]]);
      expect(await find(3, 'Pack', pack)).toEqual([[pack[3], [3], [3]]]);
      expect(await find(5, 'Pack', pack, false)).toEqual([]);
    });

    it('takes the only file of a release with the name of the special', async () => {
      expect(await find(1, 'Harbour Lights The Cartographer', ['video.mkv'])).toHaveLength(1);
      expect(await find(1, 'Harbour Lights OVA', ['video.mkv'], false)).toEqual([]);
    });

    it('goes by the number when only the release has the name', async () => {
      const names = ['A/01.mkv', 'A/02.mkv'];
      expect(await find(2, 'Harbour Lights Lost Letters', names)).toEqual([[names[0], [2], [2]]]);
    });
  });

  describe('AniList entries', () => {
    const specials = info.episodes
      .filter((e) => e.seasonNumber === 0)
      .map((e) => ({ number: e.episodeNumber, airDate: e.airDate }));

    it('belong to a special when they cover as many as they have episodes', () => {
      expect(findSpecialEntry(entries, specials, 1)).toMatchObject({
        position: 1,
        entry: { id: 1 },
      });
      expect(findSpecialEntry(entries, specials, 3)).toMatchObject({
        position: 2,
        entry: { id: 2 },
      });
      expect(findSpecialEntry(entries, specials, 5)).toBeNull();
    });

    it('are found when something else came out between the parts', () => {
      const named = [
        { number: 1, airDate: '2014-12-09', title: 'Lost Letters (1)' },
        { number: 2, airDate: '2015-01-08', title: 'A Film' },
        { number: 3, airDate: '2015-04-09', title: 'Lost Letters (2)' },
      ];
      expect(findSpecialEntry(entries, named, 3)).toMatchObject({ position: 2, entry: { id: 2 } });
      expect(findSpecialEntry(entries, named, 2)).toBeNull();
    });

    it('are left alone when anything is unclear', () => {
      expect(findSpecialEntry([entry({ episodes: 3 })], specials, 1)).toBeNull();
      expect(findSpecialEntry([entry({ episodes: null })], specials, 1)).toBeNull();
      expect(findSpecialEntry([entry({ format: 'TV' })], specials, 1)).toBeNull();
      expect(findSpecialEntry([entry({}), entry({ id: 9 })], specials, 1)).toBeNull();
    });
  });
});
