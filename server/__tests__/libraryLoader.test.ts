import { describe, expect, it } from 'vitest';
import { JellyfinError, JellyfinItemDto } from '../services/jellyfinClient.js';
import { loadLibraries } from '../services/libraryLoader.js';

const user = { userId: 'u', jellyfinToken: 't' };

/** `fails` says how often each library still answers with an error. */
const makeJellyfin = (fails: Record<string, number>, status = 500) => ({
  getUserViews: async () => [
    { Id: 'a', Name: 'Movies', CollectionType: 'movies' },
    { Id: 'b', Name: 'More Movies', CollectionType: 'movies' },
  ],
  getLibraryItems: async (_user: string, _token: string, id: string) => {
    if (fails[id]-- > 0) throw new JellyfinError('Failed', status);
    return [{ Id: `${id}1`, Name: 'A Movie', Type: 'Movie' } as JellyfinItemDto];
  },
  getLibraryEpisodes: async () => [],
});

describe('loadLibraries', () => {
  it('tries a library again after a single error', async () => {
    const loaded = await loadLibraries(makeJellyfin({ a: 1, b: 0 }), user, {});
    expect(loaded.map(({ items }) => items.length)).toEqual([1, 1]);
  });

  it('still shows the others when one library cannot be read', async () => {
    const loaded = await loadLibraries(makeJellyfin({ a: 9, b: 0 }), user, {});
    expect(loaded.map(({ items, isUnread }) => [items.length, isUnread])).toEqual([
      [0, true],
      [1, undefined],
    ]);
  });

  it('says so when none can be read', async () => {
    const jellyfin = makeJellyfin({ a: 9, b: 9 }, 401);
    await expect(loadLibraries(jellyfin, user, {})).rejects.toMatchObject({ status: 401 });
  });
});
