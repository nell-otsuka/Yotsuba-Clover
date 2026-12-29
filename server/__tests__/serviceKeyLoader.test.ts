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
    ['daemon is unreachable', new Error('Cannot connect to the Docker daemon at unix:///var/run/docker.sock')],
  ])('asks Docker only once when it %s', async (_name, err) => {
    fail(err);
    const loader = new ServiceKeyLoader('./no-such-folder', 'test');
    const keys = await loader.ensureKeys();
    expect(keys.sonarr).toBe('');
    expect(execFile).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['when Docker is not installed', Object.assign(new Error('ENOENT'), { code: 'ENOENT' })],
    ['when Docker daemon is unreachable', new Error('Cannot connect to the Docker daemon')],
  ])('retries after 10s when any key is missing %s', async (_name, err) => {
    vi.useFakeTimers();
    fail(err);
    const loader = new ServiceKeyLoader('./no-such-folder', 'test');
    await loader.ensureKeys();
    expect(execFile).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(11_000);
    await loader.ensureKeys();
    expect(execFile).toHaveBeenCalledTimes(2);
  });

  it('keeps querying remaining containers after a per-container exec timeout or killed process', async () => {
    vi.mocked(execFile).mockImplementation(((_cmd: string, args: string[], _opts: unknown, cb: Callback) => {
      if (args[1] === 'test-seerr-1') {
        cb(Object.assign(new Error('ETIMEDOUT'), { code: 'ETIMEDOUT', killed: true }));
      } else if (args[1] === 'test-sonarr-1') {
        cb(null, { stdout: '<Config><ApiKey>sonarr-key</ApiKey></Config>', stderr: '' });
      } else {
        cb(new Error('container restarting'));
      }
    }) as unknown as typeof execFile);

    const loader = new ServiceKeyLoader('./no-such-folder', 'test');
    const keys = await loader.ensureKeys();
    expect(execFile).toHaveBeenCalledTimes(5);
    expect(keys.sonarr).toBe('sonarr-key');
    expect(keys.seerr).toBe('');
  });

  it('does not keep keys that were read before a service was changed', async () => {
    let answer = () => {};
    vi.mocked(execFile).mockImplementation(((_cmd: string, args: string[], _opts: unknown, cb: Callback) => {
      if (args[1] !== 'test-sonarr-1') return cb(new Error('container restarting'));
      answer = () => cb(null, { stdout: '<Config><ApiKey>old</ApiKey></Config>', stderr: '' });
    }) as unknown as typeof execFile);
    const loader = new ServiceKeyLoader('./no-such-folder', 'test');
    const reading = loader.ensureKeys();
    await vi.waitFor(() => expect(vi.mocked(execFile).mock.calls.some(([, args]) => args?.[1] === 'test-sonarr-1')).toBe(true));
    loader.forget();
    answer();
    await reading;
    fail(new Error('container restarting'));
    expect((await loader.ensureKeys()).sonarr).toBe('');
  });

  it('preserves previously cached non-empty keys when a subsequent Docker refresh returns empty', async () => {
    vi.useFakeTimers();
    let pass = 1;
    vi.mocked(execFile).mockImplementation(((_cmd: string, args: string[], _opts: unknown, cb: Callback) => {
      if (pass === 1) {
        if (args[1] === 'test-seerr-1') {
          cb(null, {
            stdout: JSON.stringify({ main: { apiKey: 's1' }, jellyfin: { apiKey: 'j1' } }),
            stderr: '',
          });
        } else if (args[1] === 'test-sonarr-1') {
          cb(null, { stdout: '<Config><ApiKey>so1</ApiKey></Config>', stderr: '' });
        } else if (args[1] === 'test-radarr-1') {
          cb(null, { stdout: '<Config><ApiKey>ra1</ApiKey></Config>', stderr: '' });
        } else if (args[1] === 'test-prowlarr-1') {
          cb(null, { stdout: '<Config><ApiKey>pr1</ApiKey></Config>', stderr: '' });
        } else {
          cb(new Error('bazarr restarting'));
        }
        return;
      }
      if (args[1] === 'test-bazarr-1') {
        cb(null, { stdout: 'auth:\n  apikey: ba1\n', stderr: '' });
      } else {
        cb(Object.assign(new Error('ETIMEDOUT'), { code: 'ETIMEDOUT' }));
      }
    }) as unknown as typeof execFile);

    const loader = new ServiceKeyLoader('./no-such-folder', 'test');
    const first = await loader.ensureKeys();
    expect(first).toEqual({
      seerr: 's1',
      jellyfin: 'j1',
      sonarr: 'so1',
      radarr: 'ra1',
      prowlarr: 'pr1',
      bazarr: '',
    });

    pass = 2;
    vi.advanceTimersByTime(11_000);
    const second = await loader.ensureKeys();
    expect(second).toEqual({
      seerr: 's1',
      jellyfin: 'j1',
      sonarr: 'so1',
      radarr: 'ra1',
      prowlarr: 'pr1',
      bazarr: 'ba1',
    });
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
