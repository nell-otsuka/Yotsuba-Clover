import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProwlarrClient } from '../services/downloads/prowlarrClient.js';
import { ServiceKeyLoader } from '../services/serviceKeyLoader.js';
import { DEFAULT_BANNER_ROTATION_SEC, ServerSettingsStore } from '../store/serverSettingsStore.js';

describe('ServerSettingsStore', () => {
  const dirs: string[] = [];

  afterEach(() => {
    vi.restoreAllMocks();
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  });

  const makeDir = () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-settings-'));
    dirs.push(d);
    return d;
  };

  it('defaults banner rotation to 8 seconds and persists updates across reloads', () => {
    const dir = makeDir();
    const first = new ServerSettingsStore(dir);
    expect(first.get()).toEqual({
      bannerRotationSec: DEFAULT_BANNER_ROTATION_SEC,
      keepSeeding: false,
      subtitleLanguage: 'en',
      quality: 1080,
      checkSubtitles: true,
      libraries: {},
      collections: null,
      animeSeries: 'anilist',
      animeMovies: 'anilist',
      anilistSignIn: false,
      appAddress: '',
      setupDone: false,
    });

    first.update({ bannerRotationSec: 15 });
    first.update({ keepSeeding: true });
    const reloaded = new ServerSettingsStore(dir);
    expect(reloaded.get()).toMatchObject({ bannerRotationSec: 15, keepSeeding: true });

    reloaded.update({ bannerRotationSec: 0 });
    expect(new ServerSettingsStore(dir).get()).toMatchObject({ bannerRotationSec: 0, keepSeeding: true });
  });

  it('keeps the titles of a library that was in use before, until an admin moves it over', () => {
    const dir = makeDir();
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ quality: 720 }));
    const store = new ServerSettingsStore(dir);
    expect(store.get()).toMatchObject({ animeSeries: 'tmdb', animeMovies: 'tmdb', setupDone: true });
    store.update({ animeSeries: 'anilist' });
    expect(new ServerSettingsStore(dir).get()).toMatchObject({ animeSeries: 'anilist', animeMovies: 'tmdb' });
  });

  it('only takes the bare address of the app', () => {
    const store = new ServerSettingsStore(makeDir());
    for (const wrong of ['yotsuba.example.com', 'https://a.example.com/x', 'javascript:alert(1)', 5])
      expect(() => store.update({ appAddress: wrong })).toThrow('Enter an address');
    expect(store.update({ appAddress: 'http://192.0.2.4:5175' }).appAddress).toBe('http://192.0.2.4:5175');
  });

  it('asks for the first setup only on a new server', () => {
    const fresh = makeDir();
    const store = new ServerSettingsStore(fresh);
    store.update({ libraries: { a: 'anime' } });
    expect(new ServerSettingsStore(fresh).get().setupDone).toBe(false);
    store.update({ setupDone: true });
    expect(new ServerSettingsStore(fresh).get().setupDone).toBe(true);

    const used = makeDir();
    fs.writeFileSync(path.join(used, 'users.json'), '{}');
    expect(new ServerSettingsStore(used).get().setupDone).toBe(true);
  });

  it('refuses values that are not in the lists', () => {
    const store = new ServerSettingsStore(makeDir());
    expect(() => store.update({ quality: 1081 })).toThrow();
    expect(() => store.update({ subtitleLanguage: 'xx' })).toThrow();
    expect(() => store.update({ libraries: { a: 'other' } })).toThrow();
    expect(store.get().quality).toBe(1080);
  });

  it('ignores invalid persisted values and rejects invalid updates', () => {
    const dir = makeDir();
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ bannerRotationSec: 2 }));
    const store = new ServerSettingsStore(dir);
    expect(store.get().bannerRotationSec).toBe(DEFAULT_BANNER_ROTATION_SEC);
    expect(() => store.update({ bannerRotationSec: 99 })).toThrow();
    expect(() => store.update({ bannerRotationSec: 12, keepSeeding: 'yes' })).toThrow();
    expect(store.get().bannerRotationSec).toBe(DEFAULT_BANNER_ROTATION_SEC);
  });
});

describe('ProwlarrClient.getConfiguredMinSeeders', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads shared indexer minimum seeders from Prowlarr without writing anything', async () => {
    const keys = { getKeys: () => ({ prowlarr: 'pk' }) } as unknown as ServiceKeyLoader;
    const prowlarr = new ProwlarrClient('http://prowlarr:9696', keys);

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      const headers = { 'Content-Type': 'application/json' };
      if (url.endsWith('/api/v1/indexer')) {
        return new Response(
          JSON.stringify([
            {
              id: 1,
              protocol: 'torrent',
              appProfileId: 1,
              fields: [{ name: 'torrentBaseSettings.appMinimumSeeders', value: 5 }],
            },
            { id: 2, protocol: 'usenet', appProfileId: 1, fields: [] },
          ]),
          { headers }
        );
      }
      return new Response(JSON.stringify([{ id: 1, minimumSeeders: 2 }]), { headers });
    });

    expect(await prowlarr.getConfiguredMinSeeders()).toBe(5);
  });
});
