import { describe, expect, it } from 'vitest';
import { readCardId, readNumbers } from '../services/animeCards.js';
import { fillCardEpisodes } from '../services/animeCardEpisodes.js';
import { countOn } from '../services/animeStart.js';
import { DownloadOverviewReader } from '../services/downloads/downloadOverview.js';
import type { DownloadManager } from '../services/downloads/downloadManager.js';
import type { ArrTitles } from '../services/downloads/arrTitles.js';
import type { AnimeLibrary, SeriesOf } from '../services/animeLibrary.js';
import type { JellyfinItemDto } from '../services/jellyfinClient.js';
import { create, facts, HALVES } from './helpers/animeLibrary.js';

const file = (season: number, number: number, change: Partial<JellyfinItemDto> = {}): JellyfinItemDto => ({
  Id: `e${season}-${number}`, Name: `File ${number}`, Type: 'Episode', ParentIndexNumber: season, IndexNumber: number,
  PremiereDate: '2026-01-04T00:00:00Z', UserData: { Played: false }, ...change,
});
const seen = (at: string) => ({ UserData: { Played: true, LastPlayedDate: at } });

const input = (files: JellyfinItemDto[], change: Partial<SeriesOf> = {}): SeriesOf => ({
  series: { Id: 's', Name: 'Paper Fox', Type: 'Series', ProviderIds: { Tvdb: '5', Tmdb: '50' } }, files, known: [], ...change,
});
const item = (change = {}) => ({
  id: 'jf-s', jellyfinId: 's', tmdbId: 50, category: 'anime', format: 'anime-series', libraryStatus: 'ready',
  title: 'Paper Fox', poster: 'p', backdrop: 'b', cast: ['kept'], ...change,
});
const split = (library: AnimeLibrary, items: ReturnType<typeof item>[], given: SeriesOf) =>
  library.split('u', items, new Map([['jf-s', given]]), 100) as Promise<Record<string, unknown>[]>;

describe('the cards of a series', () => {
  it('makes one card for each installed entry, with its own name and numbers', async () => {
    const library = create(HALVES, [facts(1), facts(2, { startDate: '2026-07-05', episodes: 3 })]);
    const cards = await split(library, [item()], input([file(1, 1), file(1, 4), file(1, 5)]));
    expect(cards).toMatchObject([
      { id: 'al-1', entryId: 1, jellyfinId: 's', title: 'Name 1', poster: 'p1', installedEpisodes: 1, joined: { 1: { from: 1 } }, cast: ['kept'] },
      { id: 'al-2', entryId: 2, title: 'Name 2', installedEpisodes: 2, joined: { 1: { from: -2, to: 2 } } },
    ]);
  });

  it('keeps watched and resume apart, with the real numbers', async () => {
    const library = create(HALVES, [facts(1), facts(2)]);
    const cards = await split(library, [item()], input([
      file(1, 1, seen('2026-02-01T00:00:00Z')), file(1, 2, seen('2026-02-02T00:00:00Z')), file(1, 3, seen('2026-02-03T00:00:00Z')),
      file(1, 4, seen('2026-08-01T00:00:00Z')), file(1, 5),
    ]));
    expect(cards[0]).toMatchObject({ watched: true, resumeEpisode: undefined, lastPlayedAt: '2026-02-03T00:00:00Z' });
    expect(cards[1]).toMatchObject({ watched: undefined, resumeSeason: 1, resumeEpisode: 5 });
  });

  it('goes on after episodes that were seen elsewhere, and names a missing one', async () => {
    const known = [1, 2, 3].map((number) => ({ season: 2, number, airDate: '2026-07-05' }));
    const library = create(HALVES, [facts(1), facts(2)], [{ id: 2, progress: 1, seenAt: '2026-08-01T00:00:00Z', status: 'CURRENT' }]);
    const [second] = await split(library, [item()], input([file(1, 6)], { known }));
    // TMDB calls it season 2, episode 2. The file will be season 1, episode 5
    expect(second).toMatchObject({ id: 'al-2', nextMissing: { season: 1, episode: 5 }, listStatuses: ['CURRENT'] });
  });

  it('has the dates of AniList, also for an episode that is installed early', async () => {
    const airings = [{ episode: 2, at: '2099-01-02T10:00:00.000Z' }];
    const library = create(HALVES, [facts(1), facts(2, { airings })]);
    const cards = await split(library, [item({ upcoming: [{ label: 'S1 E6', airDate: '2099-01-10' }] })], input([file(1, 1), file(1, 5)]));
    expect(cards[0].upcoming).toBeUndefined();
    expect(cards[1].upcoming).toEqual([
      { label: 'E2', airDate: '2099-01-02T10:00:00.000Z', isInstalled: true },
    ]);
  });

  it('knows what comes next of a season that has no card, once for each series', async () => {
    const raw = { ...HALVES, 'anilist:3': { 'tmdb_show:50:s3': { '1-3': '1-3' } } };
    const airings = [{ episode: 1, at: '2099-01-02T10:00:00.000Z' }];
    const library = create(raw, [facts(1), facts(2), facts(3, { airings, status: 'NOT_YET_RELEASED' })]);
    const cards = await split(library, [item()], input([file(1, 1), file(1, 4)]));
    expect(cards.map((card) => card.partsUpcoming)).toEqual([
      [{ entryId: 3, title: 'Name 3', poster: 'p3', label: 'E1', airDate: '2099-01-02T10:00:00.000Z' }], undefined,
    ]);
    const own = await split(library, [item(), item({ id: 'al-3', entryId: 3, libraryStatus: 'saved' })], input([file(1, 1)]));
    expect(own.map(({ id, partsUpcoming }) => [id, partsUpcoming])).toEqual([['al-1', undefined], ['al-3', undefined]]);
  });

  it('divides a rewatch by the seasons of a card', async () => {
    const raw = { 'anilist:1': { 'tvdb_show:5:s1': { '1-2': '1-2' } }, 'anilist:2': { 'tvdb_show:5:s2': { '1-2': '1-2' } } };
    const cards = await split(create(raw, [facts(1), facts(2)]), [item()], input(
      [file(1, 1, seen('2026-02-01T00:00:00Z')), file(1, 2), file(2, 1)],
      { rewatch: { seasons: [1], sortedAt: '2026-01-01T00:00:00Z' } }
    ));
    expect(cards[0]).toMatchObject({ rewatch: { seasons: [1] }, resumeSeason: 1, resumeEpisode: 2 });
    expect(cards[1].rewatch).toBeUndefined();
  });

  it('starts over with one of two cards that share a season', async () => {
    const files = [1, 2, 3, 4, 5].map((number) => file(1, number, number < 4 ? seen('2026-02-01T00:00:00Z') : {}));
    const rewatch = { seasons: [1], sortedAt: '2026-09-01T00:00:00Z', cards: { 2: '2026-09-01T00:00:00Z' } };
    const cards = await split(create(HALVES, [facts(1), facts(2, { startDate: '2026-07-05' })]), [item()], input(files, { rewatch }));
    expect(cards[0].watched).toBe(true);
    expect(cards[0].rewatch).toBeUndefined();
    expect(cards[1]).toMatchObject({ rewatch: { seasons: [1] }, resumeSeason: 1, resumeEpisode: 4 });
  });

  it('leaves Continue Watching for one card only', async () => {
    const paused = { id: 1, progress: 1, status: 'PAUSED' as const, seenAt: '', shelvedAt: '2026-05-01T00:00:00Z' };
    const second = facts(2, { startDate: '2026-07-05' });
    const files = [file(1, 1, seen('2026-02-01T00:00:00Z')), file(1, 2), file(1, 4, seen('2026-08-01T00:00:00Z')), file(1, 5)];
    const shelved = async (library: AnimeLibrary) =>
      (await split(library, [item()], input(files))).map((card) => Boolean(card.shelved));
    expect(await shelved(create(HALVES, [facts(1), second], [paused]))).toEqual([true, false]);
    const left = { getLeftTitles: () => ({ 'al-2': '2026-08-02T00:00:00Z' }) };
    expect(await shelved(create(HALVES, [facts(1), second], [], 'anilist', left))).toEqual([false, true]);
    // Taken out before there were cards, and one of them was played since
    const whole = { getLeftTitles: () => ({ s: '2026-06-01T00:00:00Z' }) };
    expect(await shelved(create(HALVES, [facts(1), second], [], 'anilist', whole))).toEqual([true, false]);
  });

  it('shows the pictures that were chosen for a card', async () => {
    const getArtwork = (id: number) => (id === 2 ? { poster: 'own', artworkBytes: 5 } : { artworkBytes: 0 });
    const library = create(HALVES, [facts(1), facts(2, { startDate: '2026-07-05' })], [], 'anilist', { getArtwork });
    const cards = await split(library, [item()], input([file(1, 1), file(1, 4)]));
    expect(cards.map(({ poster, backdrop, artworkBytes }) => [poster, backdrop, artworkBytes])).toEqual([
      ['p1', 'b1', undefined], ['own', 'b2', 5],
    ]);
  });

  it('says which card an episode is on, and nothing for titles without cards', () => {
    const own = { itemId: 'e', season: 1, number: 5, lastNumber: 5 };
    const { series } = input([]);
    expect(create(HALVES, []).place(series, [own])).toEqual([{ entryId: 2, own: 2, episode: own }]);
    expect(create(HALVES, [], [], 'tmdb').place(series, [own])).toBeNull();
    expect(create(HALVES, []).place({ Id: 'm', Name: 'M', Type: 'Movie', ProviderIds: { Tmdb: '7' } }, [own])).toBeNull();
  });

  it('counts an entry that is only made of specials like any other', async () => {
    const raw = { ...HALVES, 'anilist:3': { 'tvdb_show:5:s0': { '1-2': '3-4' } } };
    const library = create(raw, [facts(1), facts(3, { format: 'OVA', startDate: '2027-01-01' })]);
    const cards = await split(library, [item()], input([
      file(1, 1), file(0, 1, { PremiereDate: '2027-05-01' }), file(0, 3, seen('2027-02-01T00:00:00Z')), file(0, 4),
    ]));
    expect(cards.map(({ id, installedEpisodes, hasSpecials }) => [id, installedEpisodes, hasSpecials])).toEqual([
      ['al-1', 2, true], ['al-3', 2, undefined],
    ]);
    expect(cards[1]).toMatchObject({ resumeSeason: 0, resumeEpisode: 4, joined: { 0: { from: -1, to: 2, numbers: { 3: 1, 4: 2 } } } });
  });

  it('leaves files without an entry on the card of the series', async () => {
    const cards = await split(create(HALVES, [facts(1), facts(2)]), [item()], input([file(1, 1), file(7, 1), file(1, 9, { IndexNumber: undefined })]));
    expect(cards.map(({ id, title, installedEpisodes }) => [id, title, installedEpisodes])).toEqual([
      ['al-1', 'Name 1', 1], ['jf-s', 'Paper Fox', 2],
    ]);
  });

  it('leaves the series whole until AniList said what its entries are, and with TMDB', async () => {
    const files = input([file(1, 1), file(1, 4)]);
    expect(await split(create(HALVES, [facts(1)]), [item()], files)).toEqual([item()]);
    expect(await split(create(HALVES, [facts(1), facts(2)], [], 'tmdb'), [item()], files)).toEqual([item()]);
  });

  it('keeps chosen pictures on the first card', async () => {
    const own = item({ artworkBytes: 9, poster: '/api/library/custom-artwork/tv/50/Primary', backdrop: 'b' });
    const cards = await split(create(HALVES, [facts(1), facts(2, { startDate: '2026-07-05' })]), [own], input([file(1, 4), file(1, 1)]));
    expect(cards.map(({ poster, backdrop, artworkBytes }) => [poster, backdrop, artworkBytes])).toEqual([
      [own.poster, 'b1', 9], ['p2', 'b2', undefined],
    ]);
  });

  it('shows saved titles and movies as their entry, and none twice', async () => {
    const raw = { ...HALVES, 'anilist:9': { 'tmdb_movie:90': {} } };
    const library = create(raw, [facts(1, { startDate: '2026-07-05' }), facts(2), facts(9, { format: 'MOVIE' })]);
    const saved = item({ id: 'tmdb-tv-50', libraryStatus: 'saved', jellyfinId: undefined });
    const movie = item({ id: 'jf-m', format: 'anime-movie', tmdbId: 90 });
    expect((await split(library, [saved, movie], input([]))).map(({ id, title }) => [id, title])).toEqual([
      ['al-2', 'Name 2'], ['al-9', 'Name 9'],
    ]);
    const cards = await split(library, [item(), { ...saved, id: 'al-2', entryId: 2 } as never], input([file(1, 4)]));
    expect(cards.map(({ id, libraryStatus }) => [id, libraryStatus])).toEqual([['al-2', 'ready']]);
  });

  it('fills joined on saved AniList cards and ignores stale TMDB joined', async () => {
    const raw = { ...HALVES, 'anilist:3': { 'tvdb_show:5:s0': { '1-2': '42-43' } } };
    const library = create(raw, [facts(1), facts(2), facts(3, { format: 'SPECIAL', episodes: 2 })]);
    const saved = item({
      id: 'al-3',
      entryId: 3,
      libraryStatus: 'saved',
      jellyfinId: undefined,
      joined: { 1: { from: 1, to: 12 } },
    });
    const [card] = await split(library, [saved], input([]));
    expect(card.joined).toEqual({ 0: { from: -40, to: 2, numbers: { 42: 1, 43: 2 } } });
  });

  it('fills unlisted episodes when AniList counts more than sites list, without ratio duplication', () => {
    const ep = [{ season: 0, number: 25, own: 1, lastOwn: 2 }];
    expect(fillCardEpisodes(ep, facts(1, { episodes: 2 }), () => undefined)).toHaveLength(1);
    const filled = fillCardEpisodes(
      [{ season: 0, number: 42, own: 1 }],
      facts(1, { format: 'SPECIAL', episodes: 2, startDate: '2026-12-31', endDate: '2026-12-31' }),
      () => undefined
    );
    expect(filled).toEqual([
      { season: 0, number: 42, own: 1 },
      { season: -1, number: 2, own: 2, unlisted: true },
    ]);
  });

  it('emits single-span places from countOn when no site episodes are loaded yet', () => {
    expect(countOn({ site: 'tvdb', id: 5 }, { season: 2, number: 3 }, [], 4)).toEqual([
      { site: 'tvdb', show: 5, season: 2, spans: [{ entry: [1, 4], season: [[3, 6]] }] },
    ]);
  });

  it('attaches AniList joined numbers to downloads in DownloadOverviewReader', async () => {
    const manager = {
      isTorrentClientAnswering: true,
      list: () => [{
        id: 'd1',
        target: { tmdbId: 50, entryId: 3, format: 'anime-series', title: 'Special Entry' },
        season: 0,
        step: 'downloading',
        startedAt: '2026-12-31T00:00:00Z',
        parts: [],
        episodes: [42],
      }],
      getTorrents: () => [],
      getLivePart: () => undefined,
      isCancelling: () => false,
      freeGB: () => 100,
    } as unknown as DownloadManager;
    const titles = { sources: [] } as unknown as ArrTitles;
    const joined = { 0: { from: -40, to: 2, numbers: { 42: 1, 43: 2 } } };
    const reader = new DownloadOverviewReader(manager, titles, (t) => (t.entryId === 3 ? joined : undefined));
    const overview = await reader.read();
    expect(overview.downloads[0].joined).toEqual(joined);
  });

  it('reads the entry from the id of a card', () => {
    expect(['al-12', 'al-0', 'al-x', 'jf-12', 'tmdb-tv-12'].map(readCardId)).toEqual([12, null, null, null, null]);
  });
});

describe('readNumbers', () => {
  it('lists every number for season 0, mid-season starts, and uneven runs while skipping unlisted', () => {
    const at = (season: number, number: number, own: number, unlisted?: true) => ({ season, number, own, unlisted });
    expect(readNumbers([at(1, 13, 1), at(1, 14, 2), at(2, 1, 3), at(-1, 4, 4, true)])).toEqual({
      1: { from: -11, to: 2, numbers: { 13: 1, 14: 2 } },
      2: { from: 3, to: 3 },
    });
    expect(readNumbers([at(0, 2, 1), at(0, 5, 2)])[0]).toEqual({ from: 0, to: 2, numbers: { 2: 1, 5: 2 } });
  });
});
