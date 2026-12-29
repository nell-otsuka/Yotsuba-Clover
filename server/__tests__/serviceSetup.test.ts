import fs from 'node:fs';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listServices, readServices, ServerConfig } from '../config.js';
import { ServiceKeyLoader } from '../services/serviceKeyLoader.js';
import { ServiceSetup } from '../services/serviceSetup.js';
import { ServiceSettingsStore } from '../store/serviceSettingsStore.js';

describe('ServiceSetup', () => {
  let dir: string;
  let server: http.Server;
  let address: string;
  let sentKeys: string[] = [];
  const onChanged = vi.fn();

  /** Starts like the server does, with what `.env` says. */
  const start = (env: Record<string, string> = {}, hasVpn = false) => {
    const store = new ServiceSettingsStore(dir, env);
    const config = readServices((name) => env[name]) as ServerConfig;
    const keys = new ServiceKeyLoader(
      dir,
      'none',
      (service) => service === 'jellyfin' || listServices(config).includes(service),
      () => config.apiKeys
    );
    vi.spyOn(keys, 'find').mockResolvedValue('');
    vi.spyOn(keys, 'ensureKeys').mockImplementation(async () => config.apiKeys);
    const setup = new ServiceSetup(config, store, keys, onChanged, async () => hasVpn);
    return { config, keys, setup };
  };

  const stateOf = async (setup: ServiceSetup, id: string) =>
    (await setup.list()).find((s) => s.id === id);

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-services-'));
    onChanged.mockClear();
    sentKeys = [];
    server = http.createServer((req, res) => {
      const send = (status: number, body: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(body));
      };
      if (req.url === '/api/v3/system/status') {
        if (req.headers['x-api-key'] !== 'good') return send(401, {});
        return send(200, { appName: 'Sonarr' });
      }
      if (req.url === '/') return void res.end('<title>Sonarr</title>');
      if (req.headers.authorization) sentKeys.push(String(req.headers.authorization));
      if (req.url === '/System/Info/Public') return send(200, { ProductName: 'Jellyfin Server' });
      if (req.url?.endsWith('/u1')) {
        return send(String(req.headers.authorization).includes('Token="mine"') ? 200 : 401, {});
      }
      send(404, {});
    });
    server.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('adds a service that works at once, and after a restart', async () => {
    const { config, setup } = start();
    await setup.save('sonarr', { address: ` ${address.replace('http://', '')}/ `, apiKey: 'good' });
    expect(config).toMatchObject({ sonarrUrl: address, apiKeys: { sonarr: 'good' } });
    expect(listServices(config)).toEqual(['sonarr']);
    expect(onChanged).toHaveBeenCalledOnce();
    expect(start().config.sonarrUrl).toBe(address);
  });

  it('never tells a key, only where it comes from', async () => {
    const { setup, config } = start();
    await setup.save('sonarr', { address, apiKey: 'good' });
    expect(await stateOf(setup, 'sonarr')).toEqual({
      id: 'sonarr',
      isOn: true,
      fields: { address, apiKey: 'set' },
    });
    config.apiKeys.radarr = 'from a file';
    expect((await stateOf(setup, 'radarr'))?.fields.apiKey).toBe('found');
    expect(JSON.stringify(await setup.list())).not.toMatch(/good|from a file/);
  });

  it('shows Gluetun as on when Docker finds it, without anything to remove', async () => {
    expect(await stateOf(start().setup, 'gluetun')).toMatchObject({ isOn: false });
    const found = await stateOf(start({}, true).setup, 'gluetun');
    expect(found).toMatchObject({ isOn: true, isFound: true });
    const typed = await stateOf(start({ GLUETUN_URL: 'http://vpn:8000' }, true).setup, 'gluetun');
    expect(typed?.isOn).toBe(true);
    expect(typed?.isFound).toBeUndefined();
  });

  it('keeps nothing that does not work, and says why', async () => {
    const { config, setup } = start({ SONARR_URL: 'http://old:1' });
    const wrong = (id: 'sonarr' | 'radarr', typed: object) => setup.save(id, typed);
    await expect(wrong('sonarr', { address, apiKey: 'bad' })).rejects.toThrow('key is wrong');
    await expect(wrong('sonarr', { address })).rejects.toThrow('Enter the API key');
    await expect(wrong('radarr', { address, apiKey: 'good' })).rejects.toThrow(
      'This is Sonarr, not Radarr'
    );
    await expect(wrong('sonarr', { address: '' })).rejects.toThrow('Enter the address');
    await expect(wrong('sonarr', { address: 'http://a:b@host' })).rejects.toThrow(
      'only the address'
    );
    await expect(wrong('sonarr', { address: 'http://127.0.0.1:1', apiKey: 'x' })).rejects.toThrow(
      'Sonarr does not answer'
    );
    expect(config.sonarrUrl).toBe('http://old:1');
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('keeps the key when only the address changes, and uses a key it finds', async () => {
    const { config, setup, keys } = start({ SONARR_URL: 'http://old:1', SONARR_API_KEY: 'good' });
    await setup.save('sonarr', { address, apiKey: '' });
    expect(config).toMatchObject({ sonarrUrl: address, apiKeys: { sonarr: 'good' } });

    setup.remove('sonarr');
    vi.mocked(keys.find).mockResolvedValue('good');
    await setup.save('sonarr', { address });
    expect(config.sonarrUrl).toBe(address);
    expect(config.apiKeys.sonarr).toBe('');
  });

  it('turns a service of .env off, until .env itself is changed', async () => {
    const env = { SONARR_URL: address, SONARR_API_KEY: 'good' };
    const { config, setup } = start(env);
    setup.remove('sonarr');
    expect(listServices(config)).toEqual([]);
    expect(start(env).config.sonarrUrl).toBe('');
    expect(start({ ...env, SONARR_URL: 'http://new:1' }).config.sonarrUrl).toBe('http://new:1');
  });

  it('keeps what was set in the app when the line in .env is taken out', async () => {
    const { setup } = start({ SONARR_URL: 'http://old:1' });
    await setup.save('sonarr', { address, apiKey: 'good' });
    expect(start().config.sonarrUrl).toBe(address);
  });

  it('forgets a saved key, but only when asked to', async () => {
    const { config, setup } = start({ JELLYFIN_API_KEY: 'mine' });
    const admin = { userId: 'u1', jellyfinToken: 'mine' };
    await setup.save('jellyfin', { address, apiKey: '' }, admin);
    expect(config.apiKeys.jellyfin).toBe('mine');
    await setup.save('jellyfin', { address, apiKey: null }, admin);
    expect(config.apiKeys.jellyfin).toBe('');
  });

  it('reads an address of .env without http://', () => {
    expect(start({ JELLYFIN_URL: 'my-server:8096/' }).config.jellyfinUrl).toBe(
      'http://my-server:8096'
    );
  });

  it('only moves to a Jellyfin that knows the admin, and never removes it', async () => {
    const { config, setup } = start({ JELLYFIN_URL: 'http://old:8096' });
    const move = (jellyfinToken: string) =>
      setup.save('jellyfin', { address }, { userId: 'u1', jellyfinToken });
    await expect(move('other')).rejects.toThrow('another Jellyfin');
    expect(config.jellyfinUrl).toBe('http://old:8096');
    await move('mine');
    expect(config.jellyfinUrl).toBe(address);
    expect(() => setup.remove('jellyfin')).toThrow('needs Jellyfin');
  });

  it('does not send the saved Jellyfin key to an address typed before anyone signed in', async () => {
    const { config, setup } = start({ JELLYFIN_URL: 'http://192.0.2.10:8096', JELLYFIN_API_KEY: 'secret' });
    await setup.save('jellyfin', { address });
    expect(config.jellyfinUrl).toBe(address);
    expect(sentKeys.join()).not.toContain('secret');
  });

  it('keeps the old setting when the new one cannot be written', async () => {
    const { setup } = start({ JELLYFIN_URL: 'http://192.0.2.10:8096' });
    vi.spyOn(fs, 'writeFileSync').mockImplementation(() => { throw new Error('disk full'); });
    await expect(setup.save('jellyfin', { address })).rejects.toThrow('disk full');
    expect((await stateOf(setup, 'jellyfin'))?.fields.address).toBe('http://192.0.2.10:8096');
  });

  it('only offers what is not in use yet', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: unknown) => {
      asked.push(new URL(String(url)).port);
      throw new Error('nobody there');
    });
    try {
      const { setup } = start({ JELLYFIN_URL: address });
      await setup.find();
      expect(asked).toContain('8989');
      expect(asked).not.toContain('8096');
      // The first page asks for it, before there is one
      await setup.find(['jellyfin']);
      expect(asked).toContain('8096');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
