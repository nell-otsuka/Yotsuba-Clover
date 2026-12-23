import { execFile } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { extractYamlApiKey, ServiceKeyLoader } from '../services/serviceKeyLoader.js';

vi.mock('node:child_process', () => ({ execFile: vi.fn() }));

type Callback = (err: Error | null, result?: { stdout: string; stderr: string }) => void;

const fail = (err: Error) =>
  vi.mocked(execFile).mockImplementation(((_cmd: string, _args: string[], _opts: unknown, cb: Callback) => {
    cb(err);
  }) as unknown as typeof execFile);

describe('extractYamlApiKey', () => {
  it('reads apikey only from the auth block and ignores sonarr apikey', () => {
    const yaml = [
      'sonarr:',
      '  apikey: wrong-sonarr-key',
      'auth:',
      '  enabled: false',
      '  apikey: bazarr-real-key',
      'radarr:',
      '  apikey: wrong-radarr-key',
    ].join('\n');
    expect(extractYamlApiKey(yaml)).toBe('bazarr-real-key');
  });

  it('returns empty string when auth block has no apikey', () => {
    const yaml = [
      'auth:',
      '  enabled: false',
      'sonarr:',
      '  apikey: wrong-sonarr-key',
    ].join('\n');
    expect(extractYamlApiKey(yaml)).toBe('');
  });
});

describe('ServiceKeyLoader', () => {
  beforeEach(() => {
    vi.mocked(execFile).mockReset();
    for (const name of ['SEERR', 'JELLYFIN', 'SONARR', 'RADARR', 'PROWLARR', 'BAZARR']) {
      vi.stubEnv(`${name}_API_KEY`, '');
    }
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it.each([
    ['is not installed', Object.assign(new Error('spawn docker ENOENT'), { code: 'ENOENT' })],
    ['does not answer', Object.assign(new Error('spawn docker ETIMEDOUT'), { code: 'ETIMEDOUT' })],
  ])('asks Docker only once when it %s', async (_name, err) => {
    fail(err);
    const loader = new ServiceKeyLoader('./no-such-folder', 'test');
    const keys = await loader.ensureKeys();
    expect(keys.sonarr).toBe('');
    expect(execFile).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['when Docker is not installed', 'ENOENT'],
    ['when Docker does not answer', 'ETIMEDOUT'],
  ])('retries after 10s when any key is missing %s', async (_name, code) => {
    vi.useFakeTimers();
    fail(Object.assign(new Error(code), { code }));
    const loader = new ServiceKeyLoader('./no-such-folder', 'test');
    await loader.ensureKeys();
    expect(execFile).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(11_000);
    await loader.ensureKeys();
    expect(execFile).toHaveBeenCalledTimes(2);
  });

  it('deduplicates concurrent ensureKeys calls', async () => {
    let resolveCb!: Callback;
    vi.mocked(execFile).mockImplementation(((_cmd: string, args: string[], _opts: unknown, cb: Callback) => {
      if (args[1] === 'test-seerr-1') {
        resolveCb = cb;
      } else {
        cb(new Error('No such container'));
      }
    }) as unknown as typeof execFile);

    const loader = new ServiceKeyLoader('./no-such-folder', 'test');
    const p1 = loader.ensureKeys();
    const p2 = loader.ensureKeys();
    expect(p1).toBe(p2);
    resolveCb(null, {
      stdout: JSON.stringify({ main: { apiKey: 's1' }, jellyfin: { apiKey: 'j1' } }),
      stderr: '',
    });
    const [k1, k2] = await Promise.all([p1, p2]);
    expect(k1).toEqual(k2);
    expect(k1.seerr).toBe('s1');
    expect(k1.jellyfin).toBe('j1');
    expect(
      vi.mocked(execFile).mock.calls.filter((c) => c[1]?.[1] === 'test-seerr-1')
    ).toHaveLength(1);
  });

  it('returns non-blocking results from getKeys while warming in the background', async () => {
    vi.mocked(execFile).mockImplementation(((_cmd: string, args: string[], _opts: unknown, cb: Callback) => {
      if (args[1] === 'test-sonarr-1') {
        cb(null, { stdout: '<Config><ApiKey>sonarr-key</ApiKey></Config>', stderr: '' });
      } else {
        cb(new Error('No such container'));
      }
    }) as unknown as typeof execFile);

    const loader = new ServiceKeyLoader('./no-such-folder', 'test');
    const initial = loader.getKeys();
    expect(initial.sonarr).toBe('');
    await loader.ensureKeys();
    expect(loader.getKeys().sonarr).toBe('sonarr-key');
  });

  it('keeps looking when a single container is missing', async () => {
    fail(new Error('No such container: test-seerr-1'));
    await new ServiceKeyLoader('./no-such-folder', 'test').ensureKeys();
    expect(execFile).toHaveBeenCalledTimes(5);
  });

  it('does not use Docker when every key is configured', async () => {
    for (const name of ['SEERR', 'JELLYFIN', 'SONARR', 'RADARR', 'PROWLARR', 'BAZARR']) {
      vi.stubEnv(`${name}_API_KEY`, `${name}-key`);
    }
    const loader = new ServiceKeyLoader('./no-such-folder', 'test');
    expect(loader.getKeys()).toMatchObject({ seerr: 'SEERR-key', bazarr: 'BAZARR-key' });
    expect(execFile).not.toHaveBeenCalled();
  });
});
