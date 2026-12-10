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
