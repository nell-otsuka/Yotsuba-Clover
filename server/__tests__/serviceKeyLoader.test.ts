import { execFileSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ServiceKeyLoader } from '../services/serviceKeyLoader.js';

vi.mock('node:child_process', () => ({ execFileSync: vi.fn() }));

const fail = (err: Error) =>
  vi.mocked(execFileSync).mockImplementation(() => {
    throw err;
  });
const load = () => new ServiceKeyLoader('./no-such-folder', 'test').getKeys();

describe('ServiceKeyLoader', () => {
  beforeEach(() => {
    vi.mocked(execFileSync).mockReset();
    for (const name of ['SEERR', 'JELLYFIN', 'SONARR', 'RADARR', 'PROWLARR', 'BAZARR']) {
      vi.stubEnv(`${name}_API_KEY`, '');
    }
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ['is not installed', Object.assign(new Error('spawnSync docker ENOENT'), { code: 'ENOENT' })],
    ['does not answer', Object.assign(new Error('spawnSync docker ETIMEDOUT'), { code: 'ETIMEDOUT' })],
  ])('asks Docker only once when it %s', (_name, err) => {
    fail(err);
    expect(load().sonarr).toBe('');
    expect(execFileSync).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['soon when Docker is not installed', 'ENOENT', 2],
    ['later when Docker does not answer', 'ETIMEDOUT', 1],
  ])('checks for missing keys again %s', (_name, code, calls) => {
    vi.useFakeTimers();
    fail(Object.assign(new Error(code), { code }));
    const loader = new ServiceKeyLoader('./no-such-folder', 'test');
    loader.getKeys();
    vi.advanceTimersByTime(11_000);
    loader.getKeys();
    expect(execFileSync).toHaveBeenCalledTimes(calls);
    vi.useRealTimers();
  });

  it('keeps looking when a single container is missing', () => {
    fail(new Error('No such container: test-seerr-1'));
    load();
    expect(execFileSync).toHaveBeenCalledTimes(5);
  });

  it('does not use Docker when every key is configured', () => {
    for (const name of ['SEERR', 'JELLYFIN', 'SONARR', 'RADARR', 'PROWLARR', 'BAZARR']) {
      vi.stubEnv(`${name}_API_KEY`, `${name}-key`);
    }
    expect(load()).toMatchObject({ seerr: 'SEERR-key', bazarr: 'BAZARR-key' });
    expect(execFileSync).not.toHaveBeenCalled();
  });
});
