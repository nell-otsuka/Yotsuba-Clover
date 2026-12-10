import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ArrClient } from '../services/arrClient.js';
import { QbitClient } from '../services/qbitClient.js';
import { SeerrClient } from '../services/seerrClient.js';
import { ServiceKeyLoader } from '../services/serviceKeyLoader.js';

const indexer = (id: number, seeders: number | null, protocol = 'torrent') => ({
  id,
  protocol,
  appProfileId: 1,
  fields: [{ name: 'torrentBaseSettings.appMinimumSeeders', value: seeders }],
});

describe('minimum seeders', () => {
  let indexers: ReturnType<typeof indexer>[];
  let writes: { method: string; path: string; body: unknown }[];

  const arr = new ArrClient(
    { sonarr: '', radarr: '', prowlarr: 'http://prowlarr.test', bazarr: '', jellyfin: '' },
    { getKeys: () => ({ prowlarr: 'key' }) } as unknown as ServiceKeyLoader,
    {} as QbitClient,
    {} as SeerrClient
  );

  beforeEach(() => {
    writes = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const path = new URL(url).pathname;
      if (init.method !== 'GET') {
        writes.push({ method: init.method!, path, body: JSON.parse(String(init.body)) });
        return Response.json({});
      }
      return Response.json(path.endsWith('/appprofile') ? [{ id: 1, minimumSeeders: 2 }] : indexers);
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads the value shared by all torrent indexers', async () => {
    indexers = [indexer(1, 5), indexer(2, 5), indexer(3, null, 'usenet')];
    expect(await arr.getDownloadSettings()).toEqual({ minSeeders: 5 });
  });

  it('uses the profile value when an indexer has none', async () => {
    indexers = [indexer(1, null), indexer(2, 2)];
    expect(await arr.getDownloadSettings()).toEqual({ minSeeders: 2 });
  });

  it('has no single value when indexers differ', async () => {
    indexers = [indexer(1, 5), indexer(2, 8)];
    expect(await arr.getDownloadSettings()).toEqual({ minSeeders: null });
  });

  it('updates every torrent indexer, then syncs Sonarr and Radarr', async () => {
    indexers = [indexer(1, 5), indexer(2, 8), indexer(3, null, 'usenet')];
    await arr.updateDownloadSettings({ minSeeders: 10 });
    expect(writes).toEqual([
      { method: 'PUT', path: '/api/v1/indexer/bulk', body: { ids: [1, 2], minimumSeeders: 10 } },
      { method: 'POST', path: '/api/v1/command', body: { name: 'ApplicationIndexerSync' } },
    ]);
  });

  it('does not claim success when there is nothing to update', async () => {
    indexers = [];
    await expect(arr.updateDownloadSettings({ minSeeders: 10 })).rejects.toThrow('No torrent indexers');
    expect(writes).toEqual([]);
  });
});
