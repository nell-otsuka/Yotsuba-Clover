import http from 'node:http';
import { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { QbitClient } from '../services/qbitClient.js';

describe('QbitClient sign-in', () => {
  let server: http.Server;
  let url: string;
  let logins: string[];
  let session: string;
  let missing: string[];
  let posts: string[];

  beforeEach(async () => {
    logins = [];
    session = 'one';
    missing = [];
    posts = [];
    server = http.createServer(async (req, res) => {
      const { pathname } = new URL(req.url!, 'http://qbit');
      let body = '';
      for await (const chunk of req) body += chunk;
      if (pathname === '/api/v2/auth/login') {
        logins.push(body);
        if (body !== 'username=mika&password=right') return res.end('Fails.');
        res.setHeader('Set-Cookie', `SID=${session}; HttpOnly; path=/`);
        return res.end('Ok.');
      }
      res.statusCode =
        req.headers.cookie !== `SID=${session}` ? 403 : missing.includes(pathname) ? 404 : 200;
      if (req.method === 'POST' && res.statusCode === 200) posts.push(`${pathname} ${body}`);
      res.end(pathname.endsWith('/version') ? 'v5.1.0' : '[]');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(() => server.close());

  it('signs in once for requests at the same time, and again when the session ends', async () => {
    const qbit = new QbitClient(url, { username: 'mika', password: 'right' });
    await Promise.all([qbit.getTorrents(), qbit.getTorrents(), qbit.ping()]);
    expect(logins).toHaveLength(1);
    session = 'two';
    expect(await qbit.ping()).toEqual({ ok: true, version: 'v5.1.0' });
    expect(logins).toHaveLength(2);
  });

  it('tries a wrong password only once, so that qBittorrent does not block this server', async () => {
    const qbit = new QbitClient(url, { username: 'mika', password: 'wrong' });
    for (let i = 0; i < 3; i++) {
      expect(await qbit.ping()).toEqual({
        ok: false,
        error: 'qBittorrent refused the username or password',
      });
    }
    expect(logins).toHaveLength(1);
  });

  it('says that a login is missing', async () => {
    expect((await new QbitClient(url).ping()).error).toBe(
      'qBittorrent needs a username and password'
    );
    expect(logins).toHaveLength(0);
  });

  it('starts and stops torrents in versions before 5.0', async () => {
    missing = ['/api/v2/torrents/start', '/api/v2/torrents/stop'];
    const qbit = new QbitClient(url, { username: 'mika', password: 'right' });
    await qbit.start('abc');
    await qbit.stop('abc');
    expect(posts).toEqual([
      '/api/v2/torrents/resume hashes=abc',
      '/api/v2/torrents/pause hashes=abc',
    ]);
  });
});
