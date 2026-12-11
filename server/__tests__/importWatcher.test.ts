import { afterEach, describe, expect, it, vi } from 'vitest';
import { ImportWatcher } from '../services/importWatcher.js';
import type { JellyfinClient } from '../services/jellyfinClient.js';
import type { ServiceKeyLoader } from '../services/serviceKeyLoader.js';

const URLS = { sonarr: 'http://sonarr', radarr: 'http://radarr' };

function setup(keys = { jellyfin: 'j', sonarr: 's', radarr: 'r' }) {
  const imports: Record<string, string | Error | undefined> = {};
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const value = imports[new URL(url).hostname];
      if (value instanceof Error) throw value;
      return Response.json({ records: value ? [{ date: value }] : [] });
    })
  );
  const refreshLibrary = vi.fn(async () => {});
  const watcher = new ImportWatcher(
    URLS,
    { getKeys: () => keys } as unknown as ServiceKeyLoader,
    { refreshLibrary } as unknown as JellyfinClient
  );
  return { imports, refreshLibrary, watcher };
}

describe('ImportWatcher', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('refreshes once for imports that finished before the start, then only for new ones', async () => {
    const { imports, refreshLibrary, watcher } = setup();
    imports.sonarr = '2026-01-01T10:00:00Z';
    await watcher.check();
    await watcher.check();
    expect(refreshLibrary).toHaveBeenCalledTimes(1);

    imports.radarr = '2026-01-01T09:00:00Z';
    await watcher.check();
    imports.sonarr = '2026-01-01T10:00:05Z';
    await watcher.check();
    await watcher.check();
    expect(refreshLibrary).toHaveBeenCalledTimes(3);
  });

  it('does nothing without imports, or when older ones are removed from the history', async () => {
    const { imports, refreshLibrary, watcher } = setup();
    await watcher.check();
    expect(refreshLibrary).not.toHaveBeenCalled();

    imports.sonarr = '2026-01-02T10:00:00Z';
    await watcher.check();
    imports.sonarr = '2026-01-01T10:00:00Z';
    await watcher.check();
    expect(refreshLibrary).toHaveBeenCalledTimes(1);
  });

  it('tries again when the refresh fails', async () => {
    const { imports, refreshLibrary, watcher } = setup();
    imports.sonarr = '2026-01-01T10:00:00Z';
    refreshLibrary.mockRejectedValueOnce(new Error('down'));
    await watcher.check();
    await watcher.check();
    await watcher.check();
    expect(refreshLibrary).toHaveBeenCalledTimes(2);
  });

  it('still follows one service when the other is out of reach', async () => {
    const { imports, refreshLibrary, watcher } = setup();
    imports.sonarr = new Error('down');
    imports.radarr = '2026-01-01T10:00:00Z';
    await watcher.check();
    expect(refreshLibrary).toHaveBeenCalledTimes(1);
  });

  it('skips services without an API key', async () => {
    const { refreshLibrary, watcher } = setup({ jellyfin: 'j', sonarr: '', radarr: '' });
    await watcher.check();
    expect(fetch).not.toHaveBeenCalled();
    expect(refreshLibrary).not.toHaveBeenCalled();
  });
});
