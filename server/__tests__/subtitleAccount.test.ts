import http from 'node:http';
import { AddressInfo } from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSettingsRoutes } from '../routes/settingsRoutes.js';
import { LibraryManager } from '../services/libraryManager.js';
import { ServiceSetup } from '../services/serviceSetup.js';
import { BazarrClient } from '../services/bazarrClient.js';
import { ServiceKeyLoader } from '../services/serviceKeyLoader.js';
import { ServerSettingsStore } from '../store/serverSettingsStore.js';

const pass = (_req: unknown, _res: unknown, next: () => void) => next();

/** A stand-in for OpenSubtitles.com and Bazarr, answering like the real ones. */
function startFakes() {
  const bazarrForms: URLSearchParams[] = [];
  const logins: { apiKey?: string; body: unknown }[] = [];
  const state = {
    username: '',
    providers: ['gestdown', 'animetosho'],
    throttled: [] as { name: string; status: string }[],
  };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const json = (o: unknown, status = 200) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(o));
      };
      if (req.url === '/os/login') {
        const sent = JSON.parse(body) as { password?: string };
        logins.push({ apiKey: req.headers['api-key'] as string, body: sent });
        if (sent.password !== 'right') return json({ message: 'Error' }, 401);
        return json({ token: 't1' });
      }
      if (req.url === '/os/logout') return json({});
      if (req.headers['x-api-key'] !== 'bk') return json({}, 401);
      if (req.url === '/api/system/settings' && req.method === 'GET') {
        return json({
          general: { enabled_providers: state.providers },
          opensubtitlescom: { username: state.username, password: 'never-sent' },
        });
      }
      if (req.url === '/api/system/settings' && req.method === 'POST') {
        const form = new URLSearchParams(body);
        bazarrForms.push(form);
        state.username = form.get('settings-opensubtitlescom-username') ?? state.username;
        state.providers = form.getAll('settings-general-enabled_providers').filter(Boolean);
        res.writeHead(204).end();
        return;
      }
      if (req.url === '/api/providers') return json({ data: state.throttled });
      json({}, 404);
    });
  });
  return { server, state, bazarrForms, logins };
}

describe('OpenSubtitles.com account in Settings', () => {
  let fakes: ReturnType<typeof startFakes>;
  let app: http.Server;
  let base: string;
  let dir: string;

  const start = async (apiKey: string) => {
    const fakeUrl = `http://127.0.0.1:${(fakes.server.address() as AddressInfo).port}`;
    const keys = { getKeys: () => ({ bazarr: 'bk' }) } as unknown as ServiceKeyLoader;
    const web = express();
    web.use(express.json());
    web.use(
      '/api/settings',
      createSettingsRoutes({
        settings: new ServerSettingsStore(dir),
        bazarr: new BazarrClient(fakeUrl, keys),
        services: {} as ServiceSetup,
        libraries: {} as LibraryManager,
        getOpenSubtitlesApiKey: () => apiKey,
        openSubtitlesApi: `${fakeUrl}/os`,
        requireAuth: pass,
        requireAdmin: pass,
      }),
    );
    app = web.listen(0, '127.0.0.1');
    await new Promise((resolve) => app.once('listening', resolve));
    base = `http://127.0.0.1:${(app.address() as AddressInfo).port}/api/settings/subtitles`;
  };

  const send = (method: string, body?: object) =>
    fetch(base, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-subs-'));
    fakes = startFakes();
    fakes.server.listen(0, '127.0.0.1');
    await new Promise((resolve) => fakes.server.once('listening', resolve));
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    app.closeAllConnections();
    fakes.server.closeAllConnections();
    await new Promise((resolve) => app.close(resolve));
    await new Promise((resolve) => fakes.server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('checks the login, then saves it in Bazarr and keeps the other sites', async () => {
    await start('app-key');
    const res = await send('PUT', { username: 'mika', password: 'right' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ username: 'mika', status: 'on', checksLogin: true });
    expect(fakes.logins[0].apiKey).toBe('app-key');
    expect(fakes.state.providers).toEqual(['gestdown', 'animetosho', 'opensubtitlescom']);
    expect(fakes.bazarrForms[0].get('settings-opensubtitlescom-password')).toBe('right');
  });

  it('refuses a wrong password and changes nothing in Bazarr', async () => {
    await start('app-key');
    const res = await send('PUT', { username: 'mika', password: 'nope' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Wrong username or password' });
    expect(fakes.bazarrForms).toHaveLength(0);
  });

  it('never sends the password back to the page', async () => {
    await start('app-key');
    await send('PUT', { username: 'mika', password: 'right' });
    const text = await (await fetch(base)).text();
    expect(text).not.toContain('right');
    expect(text).not.toContain('never-sent');
  });

  it('saves without a check when the server has no app key, and shows a failed sign-in', async () => {
    await start('');
    const res = await send('PUT', { username: 'mika', password: 'nope' });
    expect(await res.json()).toEqual({ username: 'mika', status: 'on', checksLogin: false });
    expect(fakes.logins).toHaveLength(0);
    fakes.state.throttled = [{ name: 'opensubtitlescom', status: 'AuthenticationError' }];
    expect(await (await fetch(base)).json()).toMatchObject({ status: 'wrong' });
  });

  it('removes the account and turns the site off', async () => {
    await start('app-key');
    await send('PUT', { username: 'mika', password: 'right' });
    const res = await send('DELETE');
    expect(await res.json()).toMatchObject({ username: null, status: 'off' });
    expect(fakes.state.providers).toEqual(['gestdown', 'animetosho']);
    expect(fakes.bazarrForms[1].get('settings-opensubtitlescom-username')).toBe('');
  });

  it('asks for both fields', async () => {
    await start('app-key');
    expect((await send('PUT', { username: 'mika' })).status).toBe(400);
  });
});
