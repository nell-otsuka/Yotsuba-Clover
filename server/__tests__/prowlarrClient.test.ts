import { EventEmitter } from 'node:events';
import http from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProwlarrClient } from '../services/downloads/prowlarrClient.js';
import {
  createSafeTorrentLookup,
  readBoundedResponseBlob,
  requestExternalTorrentHop,
  type ExternalTorrentRequester,
} from '../services/downloads/safeTorrentFetch.js';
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
        return new Response('torrent-bytes', { status: 200 });
      })
    );
    const requestExternal: ExternalTorrentRequester = vi.fn(async (url) => {
      const target = String(url);
      called.push(target);
      if (target === 'https://nyaa.si/download/123.torrent') {
        return {
          status: 302,
          location: 'https://mirror.nyaa.si/123.torrent',
          blob: async () => new Blob(),
        };
      }
      return {
        status: 200,
        location: null,
        blob: async () => new Blob(['torrent-bytes']),
      };
    });
    const client = new ProwlarrClient('http://prowlarr:9696', keys, requestExternal);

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

  it('blocks non-HTTP(S) initial URLs and SSRF redirects to loopback, metadata, or LAN hosts', async () => {
    const metadataIp = [169, 254, 169, 254].join('.');
    const lanIp = [10, 0, 0, 50].join('.');
    const requestExternal = vi.fn<ExternalTorrentRequester>();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(null, {
          status: 302,
          headers: { location: `http://${metadataIp}/latest/meta-data/` },
        })
      )
    );
    const client = new ProwlarrClient('http://prowlarr:9696', keys, requestExternal);

    await expect(
      client.fetchTorrent({
        title: 'Bad scheme',
        indexer: 'Evil',
        size: 1,
        seeders: 1,
        guid: 'g3',
        downloadUrl: 'file:///etc/passwd',
        categories: [],
      })
    ).rejects.toThrow('Evil did not give the torrent');

    await expect(
      client.fetchTorrent({
        title: 'Metadata redirect',
        indexer: 'Evil',
        size: 1,
        seeders: 1,
        guid: 'g4',
        downloadUrl: 'http://prowlarr:9696/1/download?apikey=pk&link=evil',
        categories: [],
      })
    ).rejects.toThrow('Evil did not give the torrent');

    await expect(
      client.fetchTorrent({
        title: 'LAN IP',
        indexer: 'Evil',
        size: 1,
        seeders: 1,
        guid: 'g5',
        downloadUrl: `http://${lanIp}:8080/api/v2/auth/login`,
        categories: [],
      })
    ).rejects.toThrow('Evil did not give the torrent');

    expect(requestExternal).not.toHaveBeenCalled();
  });

  it('says what to change when Prowlarr sends to a site in the own network', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 302, headers: { location: 'http://192.0.2.10/x' } }));
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: 'http://own-site:3333/x.torrent' } }));
    vi.stubGlobal('fetch', fetchMock);
    const requester = vi.fn();
    const client = new ProwlarrClient('http://prowlarr:9696', { getKeys: () => ({ prowlarr: 'pk' }) } as never, requester);
    await expect(
      client.fetchTorrent({
        title: 'T', indexer: 'Own Site', size: 1, seeders: 1, guid: 'g', categories: [],
        downloadUrl: 'http://prowlarr:9696/1/download?apikey=pk&link=abc',
      })
    ).rejects.toThrow('Turn off Redirect for it in Prowlarr');
    expect(requester).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('rejects DNS rebinding to private IPs and oversized torrent responses', async () => {
    const lookup = createSafeTorrentLookup('refused', (_host, _opts, cb) => {
      cb(null, [{ address: '127.0.0.1', family: 4 }]);
    });
    await expect(
      new Promise((resolve, reject) => {
        lookup('tracker.example.org', { all: true }, (err, addresses) => {
          if (err) reject(err);
          else resolve(addresses);
        });
      })
    ).rejects.toThrow('refused');

    const declaredTooBig = new Response('small', {
      status: 200,
      headers: { 'content-length': '2048' },
    });
    await expect(readBoundedResponseBlob(declaredTooBig, 'too big', 1024)).rejects.toThrow(
      'too big'
    );

    const streamedTooBig = new Response(new Uint8Array(2048), { status: 200 });
    await expect(readBoundedResponseBlob(streamedTooBig, 'too big', 1024)).rejects.toThrow(
      'too big'
    );
  });

  it('destroys external torrent response streams on 3xx and non-2xx statuses', async () => {
    for (const statusCode of [302, 500]) {
      const destroy = vi.fn();
      const fakeRes = Object.assign(new EventEmitter(), {
        statusCode,
        headers: statusCode === 302 ? { location: 'https://mirror.example.org/a.torrent' } : {},
        destroy,
      }) as unknown as http.IncomingMessage;

      vi.spyOn(http, 'request').mockImplementation(((_opts: unknown, cb: (r: http.IncomingMessage) => void) => {
        const fakeReq = Object.assign(new EventEmitter(), {
          end: () => queueMicrotask(() => cb(fakeRes)),
        });
        return fakeReq as unknown as http.ClientRequest;
      }) as typeof http.request);

      const hop = await requestExternalTorrentHop(
        new URL('http://tracker.example.org/file.torrent'),
        'refused'
      );
      expect(hop.status).toBe(statusCode);
      expect(destroy).toHaveBeenCalledTimes(1);
    }
  });

  it('cancels Prowlarr-local fetch response bodies on 3xx and non-2xx statuses', async () => {
    const cancels: ReturnType<typeof vi.fn>[] = [];
    const makeResponseWithBody = (status: number, headers?: Record<string, string>) => {
      const cancel = vi.fn(async () => undefined);
      cancels.push(cancel);
      return {
        status,
        headers: new Headers(headers),
        body: { cancel },
      } as unknown as Response;
    };

    const requestExternal = vi.fn<ExternalTorrentRequester>(async () => ({
      status: 200,
      location: null,
      blob: async () => new Blob(['ok']),
    }));

    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          makeResponseWithBody(302, { location: 'https://cdn.example.org/a.torrent' })
        )
        .mockResolvedValueOnce(makeResponseWithBody(500))
    );

    const client = new ProwlarrClient('http://prowlarr:9696', keys, requestExternal);

    const ok = await client.fetchTorrent({
      title: 'Redirected',
      indexer: 'Site',
      size: 10,
      seeders: 1,
      guid: 'g-redir',
      downloadUrl: 'http://prowlarr:9696/1/download?apikey=pk&link=a',
      categories: [],
    });
    expect('file' in ok).toBe(true);
    expect(cancels[0]).toHaveBeenCalledTimes(1);

    await expect(
      client.fetchTorrent({
        title: 'Failed',
        indexer: 'Site',
        size: 10,
        seeders: 1,
        guid: 'g-err',
        downloadUrl: 'http://prowlarr:9696/1/download?apikey=pk&link=b',
        categories: [],
      })
    ).rejects.toThrow('Site did not give the torrent');
    expect(cancels[1]).toHaveBeenCalledTimes(1);
  });
});
