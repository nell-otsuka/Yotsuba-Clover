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
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('seeds baseline on startup without refreshing, then refreshes only for newer imports', async () => {
    const { imports, refreshLibrary, watcher } = setup();
    imports.sonarr = '2026-01-01T10:00:00Z';
    await watcher.check();
    await watcher.check();
    expect(refreshLibrary).not.toHaveBeenCalled();

    // Radarr was seeded at 0 (empty history), so its first import triggers a refresh
    imports.radarr = '2026-01-01T09:00:00Z';
    await watcher.check();
    expect(refreshLibrary).toHaveBeenCalledTimes(1);

    imports.sonarr = '2026-01-01T10:00:05Z';
    await watcher.check();
    await watcher.check();
    expect(refreshLibrary).toHaveBeenCalledTimes(2);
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

  it('tries again and logs when the refresh fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { imports, refreshLibrary, watcher } = setup();
    imports.sonarr = '2026-01-01T10:00:00Z';
    await watcher.check();

    imports.sonarr = '2026-01-01T10:00:05Z';
    refreshLibrary.mockRejectedValueOnce(new Error('down'));
    await watcher.check();
    expect(warn).toHaveBeenCalled();
    await watcher.check();
    await watcher.check();
    expect(refreshLibrary).toHaveBeenCalledTimes(2);
  });

  it('still follows one service when the other is out of reach', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { imports, refreshLibrary, watcher } = setup();
    imports.sonarr = new Error('down');
    imports.radarr = '2026-01-01T10:00:00Z';
    await watcher.check();
    expect(refreshLibrary).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();

    imports.radarr = '2026-01-01T10:00:05Z';
    await watcher.check();
    expect(refreshLibrary).toHaveBeenCalledTimes(1);
  });

  it('does not duplicate a refresh already performed by DownloadManager', async () => {
    const { imports, refreshLibrary, watcher } = setup();
    imports.sonarr = '2026-01-01T10:00:00Z';
    await watcher.check();

    imports.sonarr = '2026-01-01T10:05:00Z';
    await watcher.acknowledge();
    await watcher.check();
    expect(refreshLibrary).not.toHaveBeenCalled();
  });

  it('skips services without an API key', async () => {
    const { refreshLibrary, watcher } = setup({ jellyfin: 'j', sonarr: '', radarr: '' });
    await watcher.check();
    expect(fetch).not.toHaveBeenCalled();
    expect(refreshLibrary).not.toHaveBeenCalled();
  });
});
