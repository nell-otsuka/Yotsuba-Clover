import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnimeMove, carryChoices } from '../services/animeMove.js';
import type { LibraryEpisode } from '../services/anilistLibraryMatch.js';
import type { JellyfinItemDto } from '../services/jellyfinClient.js';
import { UserProfileStore } from '../store/userProfileStore.js';
import type { SavedAniListMatch } from '../types.js';

const episode = (number: number, season = 1): LibraryEpisode => ({ itemId: `e${number}`, season, number, lastNumber: number });
const match = (mediaId: number | null, more: Partial<SavedAniListMatch> = {}): SavedAniListMatch => ({
  mediaId, localTitle: 'Harbour Stories', season: 1, confirmed: true, ...more,
});
/** Episodes 1 and 2 are entry 10, 3 is entry 20. Entry 30 belongs to it too, without files. */
const harbour = {
  title: { id: 'jf-s1', key: 'tmdb-tv-9', name: 'Harbour Stories', isMovie: false, episodes: [] },
  entries: [10, 20, 30],
  places: [
    { entryId: 20, own: 1, episode: episode(3) },
    { entryId: 10, own: 2, episode: episode(2) },
    { entryId: 10, own: 1, episode: episode(1) },
  ],
};

describe('What a user chose for a season', () => {
  it('counts for every card with its episodes when it is not synced', () => {
    const carried = carryChoices({ 'tmdb-tv-9:1': match(null) }, harbour);
    expect(Object.keys(carried).sort()).toEqual(['al-10:1', 'al-20:1']);
    expect(carried['al-10:1'].mediaId).toBeNull();
  });

  it('counts for the part it begins with, also under the older key', () => {
    const matches = { 'jf-s1:1': match(10), 'tmdb-tv-9:1@3': match(77, { startsAt: 3 }) };
    const carried = carryChoices(matches, harbour);
    expect(carried).toEqual({ 'al-20:1': match(77) });
  });

  it('leaves out what the app picked itself and what is another card of the title', () => {
    expect(carryChoices({ 'tmdb-tv-9:1': match(77, { confirmed: false }) }, harbour)).toEqual({});
    // Chosen for the whole season, before the second half had a card of its own
    expect(carryChoices({ 'tmdb-tv-9:1': match(30) }, harbour)).toEqual({});
  });

  it('never replaces what was chosen for the card itself', () => {
    const matches = { 'tmdb-tv-9:1': match(null), 'al-10:1': match(55) };
    expect(Object.keys(carryChoices(matches, harbour))).toEqual(['al-20:1']);
  });
});

describe('AnimeMove', () => {
  let dir: string;
  let profiles: UserProfileStore;
  const user = { userId: 'u1', jellyfinToken: 't' };
  const leaveSeasons = vi.fn(async () => {});
  const sources = { animeSeries: 'tmdb' as const, animeMovies: 'tmdb' as const };

  const items: Record<string, JellyfinItemDto[]> = {
    lib: [
      { Id: 's1', Name: 'Harbour Stories', Type: 'Series', ProviderIds: { Tmdb: '9' } },
      { Id: 'm1', Name: 'Harbour Film', Type: 'Movie', ProviderIds: { Tmdb: '5' } },
    ],
  };
  const create = (fails = false) =>
    new AnimeMove({
      dataDir: dir,
      jellyfin: {
        getUserViews: async () => [{ Id: 'lib', Name: 'Anime', CollectionType: 'tvshows' }],
        getLibraryItems: async (_u: string, _t: string, id: string) => {
          if (fails) throw new Error('Jellyfin does not answer');
          return items[id];
        },
        getLibraryEpisodes: async () => [
          { Id: 'e1', Name: 'One', Type: 'Episode', SeriesId: 's1', ParentIndexNumber: 1, IndexNumber: 1 },
        ],
      } as never,
      ids: { listEntries: () => [] },
      library: {
        findPlaces: async (item, episodes) =>
          episodes.map((ep) => ({ entryId: item.Type === 'Movie' ? 50 : 10, own: 1, episode: ep })),
      },
      follower: { leaveSeasons },
      profiles,
      getSources: () => sources,
      getLibraryUses: () => ({ lib: 'anime' }),
    });

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'move-'));
    leaveSeasons.mockClear();
    profiles = new UserProfileStore(dir, { syncplayServer: '' });
    profiles.setAniListMatches('u1', { 'tmdb-tv-9:1': match(null), 'tmdb-movie-5:1': match(null) });
    fs.mkdirSync(path.join(dir, 'rewatches'));
    fs.writeFileSync(path.join(dir, 'rewatches', 'u1.json'), '{}');
    fs.mkdirSync(path.join(dir, 'other'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const copies = () => (fs.existsSync(path.join(dir, 'copies')) ? fs.readdirSync(path.join(dir, 'copies')) : []);

  it('copies everything saved before anything changes, and moves only what was asked for', async () => {
    const before = fs.readFileSync(path.join(dir, 'users.json'), 'utf8');
    await create().prepare(user, { animeSeries: 'anilist' });
    const [copy] = copies();
    expect(fs.readFileSync(path.join(dir, 'copies', copy, 'users.json'), 'utf8')).toBe(before);
    expect(fs.readdirSync(path.join(dir, 'copies', copy)).sort()).toEqual(['rewatches', 'users.json']);
    expect(leaveSeasons).toHaveBeenCalledOnce();
    const saved = profiles.getAniListMatches('u1');
    expect(Object.keys(saved).sort()).toEqual(['al-10:1', 'tmdb-movie-5:1', 'tmdb-tv-9:1']);

    await create().prepare(user, { animeMovies: 'anilist' });
    expect(profiles.getAniListMatches('u1')).toHaveProperty(['al-50:1']);
    expect(leaveSeasons).toHaveBeenCalledOnce();
  });

  it('does nothing for other settings or on the way back', async () => {
    await create().prepare(user, { animeSeries: 'tmdb' });
    await create().prepare(user, {});
    expect(copies()).toEqual([]);
    expect(leaveSeasons).not.toHaveBeenCalled();
  });

  it('changes nothing when the library cannot be read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(create(true).prepare(user, { animeSeries: 'anilist' })).rejects.toThrow('Jellyfin');
    expect(copies()).toEqual([]);
    expect(profiles.getAniListMatches('u1')).not.toHaveProperty(['al-10:1']);
  });
});
