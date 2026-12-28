import { afterEach, describe, expect, it, vi } from 'vitest';
import { BazarrClient } from '../services/bazarrClient.js';
import { ServiceKeyLoader } from '../services/serviceKeyLoader.js';

const keys = { getKeys: () => ({ bazarr: 'test-key' }) } as unknown as ServiceKeyLoader;
function answer(routes: Record<string, unknown>) {
  const calls: { method: string; url: URL }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit) => {
      const url = new URL(input);
      calls.push({ method: init.method || 'GET', url });
      const body = routes[url.pathname.replace('/api/', '')];
      return new Response(body === undefined ? null : JSON.stringify(body), {
        status: body === undefined ? 204 : 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('BazarrClient.restoreSubtitleFile', () => {
  it.each([
    'C:\\Media\\Harbour Film\\Harbour Film.en.srt',
    '/media/Harbour Film/Harbour Film.en.srt',
  ])('sends only the file name of %s', async (path) => {
    const fetchMock = vi.fn(
      async (_url: string, _init: { body: FormData }) => new Response(null, { status: 204 })
    );
    vi.stubGlobal('fetch', fetchMock);
    await new BazarrClient('http://bazarr', keys).restoreSubtitleFile(
      { source: 'radarr', arrId: 4, videoId: 4, code2: 'en', hi: false, forced: false, path, size: 9 },
      'text'
    );
    const names = [...fetchMock.mock.calls[0][1].body.values()].map((v) =>
      typeof v === 'string' ? v : v.name
    );
    expect(names).toContain('Harbour Film.en.srt');
  });
});

describe('the key of Bazarr', () => {
  it('is waited for while it is still being looked up', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: { headers: Record<string, string> }) =>
      Response.json({ data: [] })
    );
    vi.stubGlobal('fetch', fetchMock);
    const slow = {
      getKeys: () => ({ bazarr: '' }),
      ensureKeys: async () => ({ bazarr: 'late-key' }),
    } as unknown as ServiceKeyLoader;
    await new BazarrClient('http://bazarr', slow).hasSubtitles('radarr', 6, []);
    expect(fetchMock.mock.calls[0][1].headers['X-Api-Key']).toBe('late-key');
  });
});

describe('BazarrClient.searchManualSubtitles', () => {
  it('does not default missing candidate language to en', async () => {
    answer({
      'providers/movies': {
        data: [{ provider: 'subdl', subtitle: 'sub-1', score: 90 }],
      },
    });
    const candidates = await new BazarrClient('http://bazarr', keys).searchManualSubtitles('radarr', 6);
    expect(candidates).toHaveLength(1);
    expect(candidates[0].language).toBe('');
  });
});

describe('BazarrClient OpenSubtitles throttle reset', () => {
  it('resets provider throttle after saving and removing OpenSubtitles credentials', async () => {
    const calls = answer({
      'system/settings': { general: { enabled_providers: ['gestdown'] } },
      providers: { ok: true },
    });
    const client = new BazarrClient('http://bazarr', keys);
    await client.saveOpenSubtitles('user', 'pass');
    await client.removeOpenSubtitles();

    const resets = calls.filter(
      (c) =>
        c.method === 'POST' &&
        c.url.pathname === '/api/providers' &&
        c.url.searchParams.get('action') === 'reset'
    );
    expect(resets).toHaveLength(2);
  });
});

describe('BazarrClient.hasSubtitles', () => {
  it('returns false for empty Sonarr episodeIds instead of vacuously returning true', async () => {
    const calls = answer({ episodes: { data: [] } });
    expect(await new BazarrClient('http://bazarr', keys).hasSubtitles('sonarr', 10, [])).toBe(
      false
    );
    expect(calls).toHaveLength(0);
  });
});
