import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProwlarrClient } from '../services/downloads/prowlarrClient.js';
import { ServiceKeyLoader } from '../services/serviceKeyLoader.js';

const keys = { getKeys: () => ({ prowlarr: 'pk' }) } as unknown as ServiceKeyLoader;

describe('ProwlarrClient', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('keeps TV category 5000 out of movie searches and includes 5070 only for anime movies', async () => {
    const seen: URL[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        seen.push(new URL(input));
        return Response.json([]);
      })
    );
    const client = new ProwlarrClient('http://prowlarr:9696', keys);

    await client.search('Alien 1979', { indexerId: 1, movie: true });
    await client.search('Mononoke 1997', { indexerId: 1, movie: true, anime: true });
    await client.search('Breaking Bad', { indexerId: 1, movie: false });

    expect(seen[0].searchParams.getAll('categories')).toEqual(['2000']);
    expect(seen[1].searchParams.getAll('categories')).toEqual(['2000', '5070']);
    expect(seen[2].searchParams.getAll('categories')).toEqual(['5000']);
  });

  it('ignores disabled indexers and computes minimum across enabled torrent indexers', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        const url = String(input);
        if (url.endsWith('/api/v1/indexer')) {
          return Response.json([
            {
              id: 1,
              enable: false,
              protocol: 'torrent',
              appProfileId: 1,
              fields: [{ name: 'torrentBaseSettings.appMinimumSeeders', value: 0 }],
            },
            {
              id: 2,
              enable: true,
              protocol: 'torrent',
              appProfileId: 1,
              fields: [{ name: 'torrentBaseSettings.appMinimumSeeders', value: 5 }],
            },
            {
              id: 3,
              enable: true,
              protocol: 'torrent',
              appProfileId: 2,
              fields: [],
            },
          ]);
        }
        return Response.json([
          { id: 1, minimumSeeders: 1 },
          { id: 2, minimumSeeders: 2 },
        ]);
      })
    );
    const client = new ProwlarrClient('http://prowlarr:9696', keys);
    expect(await client.getConfiguredMinSeeders()).toBe(2);
  });

  it('rewrites host only for Prowlarr-local URLs and follows HTTP->HTTPS 302 redirects', async () => {
    const called: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        called.push(url);
        if (url === 'http://prowlarr:9696/1/download?apikey=pk&link=abc') {
          return new Response(null, {
            status: 302,
            headers: { location: 'https://cdn.example.org/file.torrent' },
          });
        }
        if (url === 'https://nyaa.si/download/123.torrent') {
          return new Response(null, {
            status: 302,
            headers: { location: 'https://mirror.nyaa.si/123.torrent' },
          });
        }
        return new Response('torrent-bytes', { status: 200 });
      })
    );
    const client = new ProwlarrClient('http://prowlarr:9696', keys);

    const local = await client.fetchTorrent({
      title: 'Test',
      indexer: 'Site',
      size: 100,
      seeders: 1,
      guid: 'g1',
      downloadUrl: 'http://localhost:9696/1/download?apikey=pk&link=abc',
      categories: [],
    });
    expect('file' in local).toBe(true);
    expect(called.slice(0, 2)).toEqual([
      'http://prowlarr:9696/1/download?apikey=pk&link=abc',
      'https://cdn.example.org/file.torrent',
    ]);

    const external = await client.fetchTorrent({
      title: 'Test 2',
      indexer: 'Nyaa',
      size: 100,
      seeders: 1,
      guid: 'g2',
      downloadUrl: 'https://nyaa.si/download/123.torrent',
      categories: [],
    });
    expect('file' in external).toBe(true);
    expect(called.slice(2)).toEqual([
      'https://nyaa.si/download/123.torrent',
      'https://mirror.nyaa.si/123.torrent',
    ]);
  });
});
