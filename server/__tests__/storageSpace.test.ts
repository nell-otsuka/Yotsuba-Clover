import http from 'node:http';
import { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { ServiceKeyLoader } from '../services/serviceKeyLoader.js';
import { StorageSpace } from '../services/storageSpace.js';

let server: http.Server | undefined;
afterEach(() => server?.close());

const keys = { ensureKeys: async () => ({ sonarr: 'key', radarr: '' }) } as unknown as ServiceKeyLoader;

describe('StorageSpace', () => {
  it('asks Sonarr for the disk of the media folder when no path is set', async () => {
    const answers: Record<string, unknown> = {
      '/api/v3/rootfolder': [{ path: '/media/shows' }],
      '/api/v3/diskspace': [
        { path: '/', freeSpace: 1, totalSpace: 10 },
        { path: '/media', freeSpace: 400, totalSpace: 900 },
      ],
    };
    server = http
      .createServer((req, res) => {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify(answers[req.url ?? '']));
      })
      .listen(0, '127.0.0.1');
    await new Promise((done) => server!.once('listening', done));
    const { port } = server.address() as AddressInfo;
    const space = new StorageSpace('', { sonarr: `http://127.0.0.1:${port}`, radarr: '' }, keys);
    await space.refresh();
    expect(space.read()).toEqual({ freeBytes: 400, totalBytes: 900 });
  });

  it('forgets the disk of a Sonarr that was changed, also when its answer comes late', async () => {
    let answer = (_: unknown) => {};
    const late = { ensureKeys: () => new Promise((resolve) => (answer = resolve)) } as unknown as ServiceKeyLoader;
    server = http
      .createServer((_req, res) => {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify([{ path: '/', freeSpace: 400, totalSpace: 900 }]));
      })
      .listen(0, '127.0.0.1');
    await new Promise((done) => server!.once('listening', done));
    const { port } = server.address() as AddressInfo;
    const space = new StorageSpace('', { sonarr: `http://127.0.0.1:${port}`, radarr: '' }, late);
    const reading = space.refresh();
    space.forget();
    answer({ sonarr: 'key', radarr: '' });
    await reading;
    expect(space.read()).toBeNull();
  });

  it('says that it is unknown when nobody can tell', async () => {
    const space = new StorageSpace('', { sonarr: '', radarr: '' }, keys);
    await space.refresh();
    expect(space.read()).toBeNull();
  });
});
