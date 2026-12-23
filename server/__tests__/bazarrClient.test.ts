import { afterEach, describe, expect, it, vi } from 'vitest';
import { BazarrClient } from '../services/bazarrClient.js';
import { ServiceKeyLoader } from '../services/serviceKeyLoader.js';

const keys = { getKeys: () => ({ bazarr: 'test-key' }) } as unknown as ServiceKeyLoader;
const moviePath = '/data/media/movies/Taxi Driver (1976)/Taxi Driver (1976) BHDStudio.en.srt';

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

describe('BazarrClient.replaceEnglish', () => {
  it('blacklists the file on disk with the provider and id from history and detects a new subtitle', async () => {
    const nextPath = '/data/media/movies/Taxi Driver (1976)/Taxi Driver (1976) Replacement.en.srt';
    const calls: { method: string; url: URL }[] = [];
    let movieLookups = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init: RequestInit) => {
        const url = new URL(input);
        calls.push({ method: init.method || 'GET', url });
        const route = url.pathname.replace('/api/', '');
        if (route === 'movies') {
          movieLookups += 1;
          return new Response(
            JSON.stringify({
              data: [
                {
                  subtitles: [
                    { code2: 'en', forced: false, path: movieLookups === 1 ? moviePath : nextPath },
                  ],
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (route === 'movies/history') {
          return new Response(
            JSON.stringify({
              data: [
                { provider: null, subs_id: null, language: { code2: 'en' } },
                {
                  action: 0,
                  provider: 'deleted-provider',
                  subs_id: 'del-1',
                  language: { code2: 'en', forced: false },
                },
                {
                  action: 1,
                  provider: 'other',
                  subs_id: 'other-sub',
                  subtitles_path: '/other/path.en.srt',
                  language: { code2: 'en', forced: false },
                },
                {
                  action: 1,
                  provider: 'yifysubtitles',
                  subs_id: 'taxi-driver-1976-english-yify-360649',
                  subtitles_path: moviePath,
                  language: { code2: 'en', forced: false },
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(null, { status: 204 });
      })
    );

    expect(await new BazarrClient('http://bazarr', keys).replaceEnglish('radarr', 6)).toBe(true);

    const post = calls.find((c) => c.method === 'POST');
    expect(post?.url.pathname).toBe('/api/movies/blacklist');
    expect(Object.fromEntries(post!.url.searchParams)).toEqual({
      provider: 'yifysubtitles',
      subs_id: 'taxi-driver-1976-english-yify-360649',
      language: 'en',
      subtitles_path: moviePath,
      radarrid: '6',
    });
  });

  it('returns false when the exact same subtitle and history remain after blacklist', async () => {
    answer({
      movies: { data: [{ subtitles: [{ code2: 'en', forced: false, path: moviePath }] }] },
      'movies/history': {
        data: [
          {
            provider: 'yifysubtitles',
            subs_id: 'same-id',
            subtitles_path: moviePath,
            language: { code2: 'en', forced: false },
          },
        ],
      },
    });

    expect(await new BazarrClient('http://bazarr', keys).replaceEnglish('radarr', 6)).toBe(false);
  });

  it('finds the episode and its own history', async () => {
    const episodePath = '/data/media/anime/Show/Season 01/Show - S01E02.en.srt';
    const calls = answer({
      episodes: {
        data: [
          { sonarrEpisodeId: 11, season: 1, episode: 1, subtitles: [] },
          {
            sonarrEpisodeId: 12,
            season: 1,
            episode: 2,
            subtitles: [{ code2: 'en', path: episodePath }],
          },
        ],
      },
      'episodes/history': {
        data: [{ provider: 'gestdown', subs_id: 'g-2', language: { code2: 'en' } }],
      },
    });

    await new BazarrClient('http://bazarr', keys).replaceEnglish('sonarr', 3, {
      season: 1,
      episode: 2,
    });

    expect(calls.find((c) => c.url.pathname === '/api/episodes/history')?.url.search).toBe(
      '?episodeid=12',
    );
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.url.pathname).toBe('/api/episodes/blacklist');
    expect(post?.url.searchParams.get('seriesid')).toBe('3');
    expect(post?.url.searchParams.get('episodeid')).toBe('12');
    expect(post?.url.searchParams.get('subtitles_path')).toBe(episodePath);
  });

  it('refuses an embedded subtitle, which Bazarr did not download', async () => {
    answer({ movies: { data: [{ subtitles: [{ code2: 'en', path: null }] }] } });
    await expect(
      new BazarrClient('http://bazarr', keys).replaceEnglish('radarr', 6),
    ).rejects.toThrow('There is no downloaded English subtitle');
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

describe('BazarrClient.hasEnglishSubtitles', () => {
  it('returns false for empty Sonarr episodeIds instead of vacuously returning true', async () => {
    const calls = answer({ episodes: { data: [] } });
    expect(await new BazarrClient('http://bazarr', keys).hasEnglishSubtitles('sonarr', 10, [])).toBe(
      false
    );
    expect(calls).toHaveLength(0);
  });
});
