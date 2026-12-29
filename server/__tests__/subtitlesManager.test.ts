import fs from 'node:fs';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAuthMiddleware, SESSION_COOKIE } from '../middleware/auth.js';
import { createSubtitlesRoutes, groupSeriesSubtitleTracks } from '../routes/subtitlesRoutes.js';
import { BazarrClient } from '../services/bazarrClient.js';
import { ArrTitles } from '../services/downloads/arrTitles.js';
import { JellyfinClient, JellyfinItemDto } from '../services/jellyfinClient.js';
import { SessionStore } from '../store/sessionStore.js';
import { normalizeSubtitleLanguage } from '../utils/languages.js';
import {
  cleanSubtitleTitle,
  subtitleTrackKey,
  subtitleTrackSignature,
  SubtitleVisibilityStore,
} from '../store/subtitleVisibilityStore.js';
import { UserProfileStore } from '../store/userProfileStore.js';

describe('SubtitleVisibilityStore', () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-subvis-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('persists hidden embedded and external subtitle keys per item', () => {
    const store = new SubtitleVisibilityStore(dir);
    expect(store.isHidden('ep-1', 'emb:3')).toBe(false);
    store.setHidden('ep-1', 'emb:3', true);
    store.setHidden('ep-1', 'ext:twin.peaks.en.srt', true);

    const reloaded = new SubtitleVisibilityStore(dir);
    expect(reloaded.isHidden('ep-1', 'emb:3')).toBe(true);
    expect(reloaded.isHidden('ep-1', 'ext:twin.peaks.en.srt')).toBe(true);

    reloaded.setHidden('ep-1', 'emb:3', false);
    expect(reloaded.isHidden('ep-1', 'emb:3')).toBe(false);
  });

  it('removes stale entries for deleted or replaced items and persists the cleanup', () => {
    const store = new SubtitleVisibilityStore(dir);
    store.setHidden('ep-1', 'emb:3', true);
    store.setHidden('ep-2', 'emb:4', true);
    store.setHidden('ep-keep', 'emb:2', true);

    expect(store.removeItems(['ep-1', 'ep-2', 'ep-missing', ''])).toBe(2);
    expect(store.getHidden('ep-1')).toEqual([]);
    expect(store.getHidden('ep-2')).toEqual([]);
    expect(store.getHidden('ep-keep')).toEqual(['emb:2']);

    const reloaded = new SubtitleVisibilityStore(dir);
    expect(reloaded.getHidden('ep-1')).toEqual([]);
    expect(reloaded.getHidden('ep-2')).toEqual([]);
    expect(reloaded.getHidden('ep-keep')).toEqual(['emb:2']);
    expect(reloaded.removeItems(['ep-1'])).toBe(0);
  });

  it('builds stable keys for embedded and external streams', () => {
    expect(subtitleTrackKey({ Index: 4, IsExternal: false })).toBe('emb:4');
    expect(
      subtitleTrackKey({ Index: 9, IsExternal: true, Path: '/data/media/tv/Show/S01E01.en.srt' })
    ).toBe('ext:s01e01.en.srt');
  });

  it('normalizes ISO 639-1 and ISO 639-2 language codes while preserving regions', () => {
    expect(normalizeSubtitleLanguage('en')).toBe('eng');
    expect(normalizeSubtitleLanguage('eng')).toBe('eng');
    expect(normalizeSubtitleLanguage('fr')).toBe('fra');
    expect(normalizeSubtitleLanguage('fre')).toBe('fra');
    expect(normalizeSubtitleLanguage('fra')).toBe('fra');
    expect(normalizeSubtitleLanguage('ja')).toBe('jpn');
    expect(normalizeSubtitleLanguage('es')).toBe('spa');
    expect(normalizeSubtitleLanguage('de')).toBe('deu');
    expect(normalizeSubtitleLanguage('ger')).toBe('deu');
    expect(normalizeSubtitleLanguage('pt')).toBe('por');
    expect(normalizeSubtitleLanguage('it')).toBe('ita');
    expect(normalizeSubtitleLanguage('ko')).toBe('kor');
    expect(normalizeSubtitleLanguage('zh')).toBe('zho');
    expect(normalizeSubtitleLanguage('chi')).toBe('zho');
    expect(normalizeSubtitleLanguage('ru')).toBe('rus');
    expect(normalizeSubtitleLanguage('ar')).toBe('ara');
    expect(normalizeSubtitleLanguage('pt-BR')).toBe('por-br');
    expect(normalizeSubtitleLanguage('pt-BR')).not.toBe(normalizeSubtitleLanguage('pt'));
  });

  it('strips variable Jellyfin suffixes when cleaning subtitle titles', () => {
    expect(cleanSubtitleTitle('Honorifics - English - ASS', 'eng')).toBe('honorifics');
    expect(cleanSubtitleTitle('Honorifics - English - Default - ASS', 'eng')).toBe('honorifics');
    expect(cleanSubtitleTitle('Honorifics - French - Par defaut - ASS', 'fre')).toBe('honorifics');
    expect(cleanSubtitleTitle('Honorifics - French - Par défaut - ASS', 'fra')).toBe('honorifics');
    expect(cleanSubtitleTitle('English - Forced - SRT', 'en')).toBe('');
    expect(cleanSubtitleTitle('English - HI - SRT', 'eng')).toBe('');
    expect(cleanSubtitleTitle('English - SDH - SRT', 'eng')).toBe('');
    expect(cleanSubtitleTitle('English (External)', 'en')).toBe('');
    expect(cleanSubtitleTitle('Signs & Songs - eng - ASS', 'eng')).toBe('signs & songs');
  });

  it('produces matching structural signatures across default flags, ISO codes, codecs, and Bazarr/Jellyfin', () => {
    const ep1 = subtitleTrackSignature({
      label: 'Honorifics - English - Default - ASS',
      language: 'eng',
      codec: 'ass',
      isExternal: false,
    });
    const ep2 = subtitleTrackSignature({
      label: 'Honorifics - English - ASS',
      language: 'en',
      codec: 'ass',
      isExternal: false,
    });
    const ep3 = subtitleTrackSignature({
      label: 'Honorifics - eng - Par défaut - ASS',
      language: 'eng',
      codec: 'ass',
      isExternal: false,
    });
    expect(ep1).toBe(ep2);
    expect(ep2).toBe(ep3);

    const jfExt = subtitleTrackSignature({
      label: 'English (External)',
      language: 'eng',
      codec: 'subrip',
      isExternal: true,
    });
    const bazarrExt = subtitleTrackSignature({
      label: 'English',
      language: 'en',
      codec: 'srt',
      isExternal: true,
    });
    expect(jfExt).toBe(bazarrExt);

    const fr1 = subtitleTrackSignature({
      label: 'French - Par défaut - SRT',
      language: 'fre',
      codec: 'srt',
      isExternal: false,
    });
    const fr2 = subtitleTrackSignature({
      label: 'French - SRT',
      language: 'fra',
      codec: 'subrip',
      isExternal: false,
    });
    expect(fr1).toBe(fr2);

    const forced = subtitleTrackSignature({
      label: 'English - Forced - SRT',
      language: 'eng',
      codec: 'srt',
      isExternal: false,
      forced: true,
    });
    const hi = subtitleTrackSignature({
      label: 'English - SDH - SRT',
      language: 'eng',
      codec: 'srt',
      isExternal: false,
      hi: true,
    });
    const regular = subtitleTrackSignature({
      label: 'English - SRT',
      language: 'eng',
      codec: 'srt',
      isExternal: false,
    });
    expect(forced).not.toBe(regular);
    expect(hi).not.toBe(regular);
    expect(forced).not.toBe(hi);
  });

  it('groups series subtitle tracks by structural signature and tracks hidden counts and variants', () => {
    const store = new SubtitleVisibilityStore(dir);
    store.setHidden('ep-1', 'emb:3', true);

    const episodes: JellyfinItemDto[] = [
      {
        Id: 'ep-1',
        Name: 'Ep 1',
        Type: 'Episode',
        ParentIndexNumber: 1,
        MediaSources: [
          {
            Id: 's1',
            MediaStreams: [
              {
                Type: 'Subtitle',
                Index: 3,
                Language: 'eng',
                Codec: 'ass',
                DisplayTitle: 'Honorifics - English - Default - ASS',
                IsExternal: false,
              },
              {
                Type: 'Subtitle',
                Index: 4,
                Language: 'eng',
                Codec: 'ass',
                DisplayTitle: 'Signs - English - ASS',
                IsExternal: false,
                IsForced: true,
              },
            ],
          },
        ],
      },
      {
        Id: 'ep-2',
        Name: 'Ep 2',
        Type: 'Episode',
        ParentIndexNumber: 1,
        MediaSources: [
          {
            Id: 's2',
            MediaStreams: [
              {
                Type: 'Subtitle',
                Index: 5,
                Language: 'en',
                Codec: 'ass',
                DisplayTitle: 'Honorifics - English - ASS',
                IsExternal: false,
              },
            ],
          },
        ],
      },
    ];

    const grouped = groupSeriesSubtitleTracks(episodes, store);
    expect(grouped).toHaveLength(2);
    expect(grouped[0]).toMatchObject({
      language: 'eng',
      codec: 'ass',
      isExternal: false,
      forced: false,
      hi: false,
      episodeCount: 2,
      hiddenCount: 1,
      variantLabels: ['Honorifics - English - ASS', 'Honorifics - English - Default - ASS'],
    });
    expect(grouped[1]).toMatchObject({
      language: 'eng',
      codec: 'ass',
      isExternal: false,
      forced: true,
      hi: false,
      episodeCount: 1,
      hiddenCount: 0,
      variantLabels: [],
    });
  });

  it('normalizes regional language segments so pt-BR/por-br, en-US/eng-us, and zh-CN/zho-cn match identically', () => {
    expect(cleanSubtitleTitle('Signs - pt-BR - ASS', 'por-br')).toBe('signs');
    expect(cleanSubtitleTitle('Signs - pt_BR - ASS', 'por-br')).toBe('signs');
    expect(cleanSubtitleTitle('Signs - por-br - ASS', 'pt-BR')).toBe('signs');
    expect(cleanSubtitleTitle('pt-BR - ASS', 'por-br')).toBe('');
    expect(cleanSubtitleTitle('Honorifics - en-US - Default - ASS', 'eng-us')).toBe('honorifics');
    expect(cleanSubtitleTitle('zh-CN - SubRip', 'zho-cn')).toBe('');
    expect(cleanSubtitleTitle('chi-cn - SRT', 'zh-CN')).toBe('');
    expect(cleanSubtitleTitle('Signs - pt-BR - ASS', 'pt')).toBe('signs - pt-br');

    const ptShort = subtitleTrackSignature({
      label: 'pt-BR - ASS',
      language: 'pt-BR',
      codec: 'ass',
      isExternal: false,
    });
    const ptLong = subtitleTrackSignature({
      label: 'pt-BR - ASS',
      language: 'por-br',
      codec: 'ass',
      isExternal: false,
    });
    expect(ptShort).toBe(ptLong);
  });

  it('disambiguates colliding same-episode signatures by ordinal index', () => {
    const store = new SubtitleVisibilityStore(dir);
    store.setHidden('ep-1', 'emb:3', true);

    const episodes: JellyfinItemDto[] = [
      {
        Id: 'ep-1',
        Name: 'Ep 1',
        Type: 'Episode',
        ParentIndexNumber: 1,
        MediaSources: [
          {
            Id: 's1',
            MediaStreams: [
              { Type: 'Subtitle', Index: 2, Language: 'eng', Codec: 'ass', DisplayTitle: 'English - ASS', IsExternal: false },
              { Type: 'Subtitle', Index: 3, Language: 'eng', Codec: 'ass', DisplayTitle: 'English - ASS', IsExternal: false },
              { Type: 'Subtitle', Index: 4, Language: 'eng', Codec: 'ass', DisplayTitle: 'English - ASS', IsExternal: false },
            ],
          },
        ],
      },
      {
        Id: 'ep-2',
        Name: 'Ep 2',
        Type: 'Episode',
        ParentIndexNumber: 1,
        MediaSources: [
          {
            Id: 's2',
            MediaStreams: [
              { Type: 'Subtitle', Index: 5, Language: 'en', Codec: 'ass', DisplayTitle: 'English - ASS', IsExternal: false },
              { Type: 'Subtitle', Index: 6, Language: 'en', Codec: 'ass', DisplayTitle: 'English - ASS', IsExternal: false },
            ],
          },
        ],
      },
    ];

    const grouped = groupSeriesSubtitleTracks(episodes, store);
    const base = subtitleTrackSignature({
      label: 'English - ASS',
      language: 'eng',
      codec: 'ass',
      isExternal: false,
    });
    expect(grouped.map((t) => ({ sig: t.signature, eps: t.episodeCount, hidden: t.hiddenCount }))).toEqual([
      { sig: base, eps: 2, hidden: 0 },
      { sig: `${base}#2`, eps: 2, hidden: 1 },
      { sig: `${base}#3`, eps: 1, hidden: 0 },
    ]);
  });
});

describe('subtitles manager routes', () => {
  let dir: string;
  let server: http.Server;
  let base: string;
  let adminCookie: string;
  let memberCookie: string;
  let jellyfin: JellyfinClient;
  let subtitleVisibility: SubtitleVisibilityStore;
  const getVideoSubtitles = vi.fn();
  const searchManualSubtitles = vi.fn();
  const downloadManualSubtitle = vi.fn().mockResolvedValue(undefined);
  const deleteExternalSubtitle = vi.fn().mockResolvedValue(undefined);
  const refreshItem = vi.fn().mockResolvedValue(undefined);
  const getItem = vi.fn();
  const getSeriesEpisodes = vi.fn();

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-subroutes-'));
    const sessions = new SessionStore(dir);
    const profiles = new UserProfileStore(dir, { syncplayServer: '' });
    subtitleVisibility = new SubtitleVisibilityStore(dir);
    adminCookie = sessions.create({
      userId: 'admin',
      username: 'admin',
      isAdmin: true,
      jellyfinToken: 'tok-admin',
    }).sessionId;
    memberCookie = sessions.create({
      userId: 'member',
      username: 'member',
      isAdmin: false,
      jellyfinToken: 'tok-member',
    }).sessionId;

    const bazarr = {
      getProviders: vi.fn().mockResolvedValue([
        { name: 'opensubtitlescom', status: 'DownloadLimitExceeded', retry: 'in 5 hours', healthy: false },
        { name: 'animetosho', status: 'Good', retry: '', healthy: true },
      ]),
      getVideoSubtitles: getVideoSubtitles.mockResolvedValue({
        episodeId: 55,
        subtitles: [
          { code2: 'en', name: 'English', forced: false, hi: false, path: '/data/media/ep.en.srt', embedded: false },
        ],
      }),
      searchManualSubtitles: searchManualSubtitles.mockResolvedValue([
        {
          id: 'sub-1',
          provider: 'animetosho',
          subtitle: 'abc123',
          releaseInfo: 'Twin.Peaks.S01E01.1080p.BluRay',
          score: 96,
          language: 'en',
          hi: false,
          forced: false,
          uploader: 'subs',
        },
      ]),
      downloadManualSubtitle,
      deleteExternalSubtitle,
    } as unknown as BazarrClient;

    const titles = {
      findExisting: vi.fn().mockResolvedValue({ id: 10 }),
    } as unknown as ArrTitles;

    getItem.mockResolvedValue({
      Id: 'ep-1',
      Name: 'Pilot',
      Type: 'Episode',
      MediaSources: [
        {
          Id: 'src-1',
          MediaStreams: [
            { Type: 'Subtitle', Index: 2, Language: 'eng', Codec: 'subrip', DisplayTitle: 'English', IsExternal: false },
            {
              Type: 'Subtitle',
              Index: 3,
              Language: 'eng',
              Codec: 'srt',
              DisplayTitle: 'English (External)',
              IsExternal: true,
              Path: '/data/media/ep.en.srt',
            },
          ],
        },
      ],
    });
    getSeriesEpisodes.mockResolvedValue([
      {
        Id: 'ep-0',
        ParentIndexNumber: 0,
        IndexNumber: 1,
        MediaSources: [
          {
            Id: 's0',
            MediaStreams: [
              { Type: 'Subtitle', Index: 2, Language: 'eng', Codec: 'ass', DisplayTitle: 'Specials - English - ASS', IsExternal: false },
            ],
          },
        ],
      },
      {
        Id: 'ep-1',
        ParentIndexNumber: 1,
        IndexNumber: 1,
        MediaSources: [
          {
            Id: 's1',
            MediaStreams: [
              { Type: 'Subtitle', Index: 2, Language: 'eng', Codec: 'ass', DisplayTitle: 'English - ASS', IsExternal: false },
              { Type: 'Subtitle', Index: 3, Language: 'eng', Codec: 'ass', DisplayTitle: 'Honorifics - English - Default - ASS', IsExternal: false },
            ],
          },
        ],
      },
      {
        Id: 'ep-2',
        ParentIndexNumber: 1,
        IndexNumber: 2,
        MediaSources: [
          {
            Id: 's2',
            MediaStreams: [
              { Type: 'Subtitle', Index: 4, Language: 'en', Codec: 'ass', DisplayTitle: 'Honorifics - English - ASS', IsExternal: false },
            ],
          },
        ],
      },
      {
        Id: 'ep-3',
        ParentIndexNumber: 2,
        IndexNumber: 1,
        MediaSources: [
          {
            Id: 's3',
            MediaStreams: [
              { Type: 'Subtitle', Index: 2, Language: 'eng', Codec: 'ass', DisplayTitle: 'Honorifics - eng - Par défaut - ASS', IsExternal: false },
            ],
          },
        ],
      },
    ]);

    jellyfin = {
      getItem,
      getSeriesEpisodes,
      refreshItem,
    } as unknown as JellyfinClient;

    const { requireAdmin } = createAuthMiddleware(sessions, profiles);
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use(
      '/api/subtitles',
      createSubtitlesRoutes({
        bazarr,
        titles,
        jellyfin,
        subtitleVisibility,
        requireAdmin,
        pollIntervalMs: 1,
        downloadWaitMs: 5,
        deleteWaitMs: 5,
      })
    );
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(dir, { recursive: true, force: true });
    getVideoSubtitles.mockClear();
    searchManualSubtitles.mockClear();
    downloadManualSubtitle.mockClear();
    deleteExternalSubtitle.mockClear();
    refreshItem.mockClear();
    getItem.mockClear();
    getSeriesEpisodes.mockClear();
  });

  it('blocks non-admin users from managing subtitles', async () => {
    const res = await fetch(
      `${base}/api/subtitles/state?tmdbId=1920&format=tv&jellyfinItemId=ep-1&season=1&episode=1`,
      { headers: { Cookie: `${SESSION_COOKIE}=${memberCookie}` } }
    );
    expect(res.status).toBe(403);
  });

  it('lists providers and tracks, toggles visibility, downloads, and deletes external subtitles', async () => {
    const stateRes = await fetch(
      `${base}/api/subtitles/state?tmdbId=1920&format=tv&jellyfinItemId=ep-1&season=1&episode=1`,
      { headers: { Cookie: `${SESSION_COOKIE}=${adminCookie}` } }
    );
    expect(stateRes.status).toBe(200);
    const state = (await stateRes.json()) as {
      providers: { name: string; healthy: boolean }[];
      tracks: { trackKey: string; isExternal: boolean; hidden: boolean }[];
    };
    expect(state.providers).toHaveLength(2);
    expect(state.tracks).toHaveLength(2);

    const visRes = await fetch(`${base}/api/subtitles/visibility`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${SESSION_COOKIE}=${adminCookie}`,
      },
      body: JSON.stringify({ jellyfinItemId: 'ep-1', trackKey: 'emb:2', hidden: true }),
    });
    expect(visRes.status).toBe(200);
    expect(((await visRes.json()) as { hiddenKeys: string[] }).hiddenKeys).toEqual(['emb:2']);

    const dlRes = await fetch(`${base}/api/subtitles/download`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${SESSION_COOKIE}=${adminCookie}`,
      },
      body: JSON.stringify({
        tmdbId: 1920,
        format: 'tv',
        jellyfinItemId: 'ep-1',
        season: 1,
        episode: 1,
        provider: 'animetosho',
        subtitle: 'abc123',
        hi: false,
        forced: false,
      }),
    });
    expect(dlRes.status).toBe(200);
    expect(downloadManualSubtitle).toHaveBeenCalledTimes(1);
    expect(refreshItem).toHaveBeenCalledWith('tok-admin', 'ep-1');

    const delRes = await fetch(`${base}/api/subtitles`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${SESSION_COOKIE}=${adminCookie}`,
      },
      body: JSON.stringify({
        tmdbId: 1920,
        format: 'tv',
        jellyfinItemId: 'ep-1',
        season: 1,
        episode: 1,
        language: 'en',
        forced: false,
        hi: false,
        path: '/data/media/ep.en.srt',
      }),
    });
    expect(delRes.status).toBe(200);
    expect(deleteExternalSubtitle).toHaveBeenCalledTimes(1);
  });

  it('batch hides matching subtitle tracks across a season even when stream indexes shift', async () => {
    const blocked = await fetch(`${base}/api/subtitles/visibility/batch`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${SESSION_COOKIE}=${memberCookie}`,
      },
      body: JSON.stringify({
        seriesJellyfinId: 'series-1',
        season: 1,
        match: {
          label: 'Honorifics - English - ASS',
          language: 'eng',
          codec: 'ass',
          isExternal: false,
        },
        hidden: true,
      }),
    });
    expect(blocked.status).toBe(403);

    const s1Res = await fetch(`${base}/api/subtitles/visibility/batch`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${SESSION_COOKIE}=${adminCookie}`,
      },
      body: JSON.stringify({
        seriesJellyfinId: 'series-1',
        season: 1,
        match: {
          label: 'Honorifics - English - ASS',
          language: 'eng',
          codec: 'ass',
          isExternal: false,
        },
        hidden: true,
      }),
    });
    expect(s1Res.status).toBe(200);
    expect(await s1Res.json()).toEqual({ matchedEpisodes: 2, totalEpisodes: 2 });

    const allRes = await fetch(`${base}/api/subtitles/visibility/batch`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${SESSION_COOKIE}=${adminCookie}`,
      },
      body: JSON.stringify({
        seriesJellyfinId: 'series-1',
        match: {
          label: 'Honorifics - English - ASS',
          language: 'eng',
          codec: 'ass',
          isExternal: false,
        },
        hidden: true,
      }),
    });
    expect(allRes.status).toBe(200);
    expect(await allRes.json()).toEqual({ matchedEpisodes: 3, totalEpisodes: 4 });

    const ask = (episodes: string) =>
      fetch(`${base}/api/subtitles/series-state?seriesJellyfinId=series-1&episodes=${episodes}`, {
        headers: { Cookie: `${SESSION_COOKIE}=${adminCookie}` },
      });
    // Only what a card has of the series
    expect(await (await ask('1:2-9')).json()).toMatchObject({ totalEpisodes: 1 });
    expect((await ask('1:2-3,x')).status).toBe(400);
  });

  it('returns 502 from GET /state when Jellyfin fails and does not expose unmatched container paths', async () => {
    getItem.mockRejectedValueOnce(new Error('Jellyfin offline'));
    const failRes = await fetch(
      `${base}/api/subtitles/state?tmdbId=1920&format=tv&jellyfinItemId=ep-1&season=1&episode=1`,
      { headers: { Cookie: `${SESSION_COOKIE}=${adminCookie}` } }
    );
    expect(failRes.status).toBe(502);

    getItem.mockResolvedValueOnce({
      Id: 'ep-1',
      Name: 'Pilot',
      Type: 'Episode',
      MediaSources: [
        {
          Id: 'src-1',
          MediaStreams: [
            {
              Type: 'Subtitle',
              Index: 5,
              Language: 'fra',
              Codec: 'srt',
              DisplayTitle: 'French (External)',
              IsExternal: true,
              Path: '/jellyfin-only/container/path/ep.fr.srt',
            },
          ],
        },
      ],
    });
    const okRes = await fetch(
      `${base}/api/subtitles/state?tmdbId=1920&format=tv&jellyfinItemId=ep-1&season=1&episode=1`,
      { headers: { Cookie: `${SESSION_COOKIE}=${adminCookie}` } }
    );
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as { tracks: { path: string | null }[] };
    expect(body.tracks).toHaveLength(1);
    expect(body.tracks[0].path).toBeNull();
  });

  it('serves grouped series state in one Jellyfin call and applies batch visibility by signature including Season 0', async () => {
    const blocked = await fetch(`${base}/api/subtitles/series-state?seriesJellyfinId=series-1`, {
      headers: { Cookie: `${SESSION_COOKIE}=${memberCookie}` },
    });
    expect(blocked.status).toBe(403);

    const invalid = await fetch(
      `${base}/api/subtitles/series-state?seriesJellyfinId=series-1&season=abc`,
      { headers: { Cookie: `${SESSION_COOKIE}=${adminCookie}` } }
    );
    expect(invalid.status).toBe(400);

    getSeriesEpisodes.mockClear();
    const s1StateRes = await fetch(
      `${base}/api/subtitles/series-state?seriesJellyfinId=series-1&season=1`,
      { headers: { Cookie: `${SESSION_COOKIE}=${adminCookie}` } }
    );
    expect(s1StateRes.status).toBe(200);
    expect(getSeriesEpisodes).toHaveBeenCalledTimes(1);
    const s1State = (await s1StateRes.json()) as {
      totalEpisodes: number;
      tracks: {
        signature: string;
        episodeCount: number;
        hiddenCount: number;
        variantLabels: string[];
      }[];
    };
    expect(s1State.totalEpisodes).toBe(2);
    const honorificsTrack = s1State.tracks.find((t) => t.signature.startsWith('honorifics|'));
    expect(honorificsTrack).toBeDefined();
    expect(honorificsTrack!.episodeCount).toBe(2);
    expect(honorificsTrack!.hiddenCount).toBe(0);
    expect(honorificsTrack!.variantLabels).toEqual([
      'Honorifics - English - ASS',
      'Honorifics - English - Default - ASS',
    ]);

    const batchSpy = vi.spyOn(subtitleVisibility, 'setHiddenBatch');
    const batchRes = await fetch(`${base}/api/subtitles/visibility/batch`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${SESSION_COOKIE}=${adminCookie}`,
      },
      body: JSON.stringify({
        seriesJellyfinId: 'series-1',
        signature: honorificsTrack!.signature,
        hidden: true,
      }),
    });
    expect(batchRes.status).toBe(200);
    expect(await batchRes.json()).toEqual({ matchedEpisodes: 3, totalEpisodes: 4 });
    expect(batchSpy).toHaveBeenCalledTimes(1);

    const allStateRes = await fetch(
      `${base}/api/subtitles/series-state?seriesJellyfinId=series-1`,
      { headers: { Cookie: `${SESSION_COOKIE}=${adminCookie}` } }
    );
    expect(allStateRes.status).toBe(200);
    const allState = (await allStateRes.json()) as {
      totalEpisodes: number;
      tracks: { signature: string; episodeCount: number; hiddenCount: number }[];
    };
    const updatedHonorifics = allState.tracks.find((t) => t.signature === honorificsTrack!.signature);
    expect(updatedHonorifics).toMatchObject({ episodeCount: 3, hiddenCount: 3 });

    const s0StateRes = await fetch(
      `${base}/api/subtitles/series-state?seriesJellyfinId=series-1&season=0`,
      { headers: { Cookie: `${SESSION_COOKIE}=${adminCookie}` } }
    );
    expect(s0StateRes.status).toBe(200);
    const s0State = (await s0StateRes.json()) as {
      totalEpisodes: number;
      tracks: { signature: string; episodeCount: number; hiddenCount: number }[];
    };
    expect(s0State.totalEpisodes).toBe(1);
    expect(s0State.tracks[0].signature).toBe(
      subtitleTrackSignature({
        label: 'Specials - English - ASS',
        language: 'eng',
        codec: 'ass',
        isExternal: false,
      })
    );

    const s0BatchRes = await fetch(`${base}/api/subtitles/visibility/batch`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${SESSION_COOKIE}=${adminCookie}`,
      },
      body: JSON.stringify({
        seriesJellyfinId: 'series-1',
        season: 0,
        signature: s0State.tracks[0].signature,
        hidden: true,
      }),
    });
    expect(s0BatchRes.status).toBe(200);
    expect(await s0BatchRes.json()).toEqual({ matchedEpisodes: 1, totalEpisodes: 1 });
    expect(subtitleVisibility.isHidden('ep-0', 'emb:2')).toBe(true);
    expect(subtitleVisibility.isHidden('ep-1', 'emb:2')).toBe(false);
  });

  it('round-trips regional language tracks (pt-BR, en-US, zh-CN) between series-state and batch toggle', async () => {
    getSeriesEpisodes.mockResolvedValue([
      {
        Id: 'ep-1',
        ParentIndexNumber: 1,
        IndexNumber: 1,
        MediaSources: [
          {
            Id: 's1',
            MediaStreams: [
              { Type: 'Subtitle', Index: 2, Language: 'pt-BR', Codec: 'ass', DisplayTitle: 'pt-BR - ASS', IsExternal: false },
              { Type: 'Subtitle', Index: 3, Language: 'en-US', Codec: 'ass', DisplayTitle: 'Honorifics - en-US - Default - ASS', IsExternal: false },
              { Type: 'Subtitle', Index: 4, Language: 'zh-CN', Codec: 'subrip', DisplayTitle: 'zh-CN - SubRip', IsExternal: false },
            ],
          },
        ],
      },
      {
        Id: 'ep-2',
        ParentIndexNumber: 1,
        IndexNumber: 2,
        MediaSources: [
          {
            Id: 's2',
            MediaStreams: [
              { Type: 'Subtitle', Index: 5, Language: 'por-br', Codec: 'ass', DisplayTitle: 'por-br - ASS', IsExternal: false },
              { Type: 'Subtitle', Index: 6, Language: 'eng-us', Codec: 'ass', DisplayTitle: 'Honorifics - eng-us - ASS', IsExternal: false },
              { Type: 'Subtitle', Index: 7, Language: 'zho-cn', Codec: 'srt', DisplayTitle: 'zho-cn - SRT', IsExternal: false },
            ],
          },
        ],
      },
    ]);

    const stateRes = await fetch(
      `${base}/api/subtitles/series-state?seriesJellyfinId=series-reg&season=1`,
      { headers: { Cookie: `${SESSION_COOKIE}=${adminCookie}` } }
    );
    expect(stateRes.status).toBe(200);
    const state = (await stateRes.json()) as {
      totalEpisodes: number;
      tracks: { signature: string; language: string; episodeCount: number; hiddenCount: number }[];
    };
    expect(state.totalEpisodes).toBe(2);
    expect(state.tracks).toHaveLength(3);
    for (const track of state.tracks) {
      expect(track.episodeCount).toBe(2);
      const batchRes = await fetch(`${base}/api/subtitles/visibility/batch`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${SESSION_COOKIE}=${adminCookie}`,
        },
        body: JSON.stringify({
          seriesJellyfinId: 'series-reg',
          season: 1,
          signature: track.signature,
          hidden: true,
        }),
      });
      expect(batchRes.status).toBe(200);
      expect(await batchRes.json()).toEqual({ matchedEpisodes: 2, totalEpisodes: 2 });
    }

    expect(subtitleVisibility.isHidden('ep-1', 'emb:2')).toBe(true);
    expect(subtitleVisibility.isHidden('ep-2', 'emb:5')).toBe(true);
    expect(subtitleVisibility.isHidden('ep-1', 'emb:3')).toBe(true);
    expect(subtitleVisibility.isHidden('ep-2', 'emb:6')).toBe(true);
    expect(subtitleVisibility.isHidden('ep-1', 'emb:4')).toBe(true);
    expect(subtitleVisibility.isHidden('ep-2', 'emb:7')).toBe(true);
  });

  it('toggles colliding untitled EN ASS tracks independently by ordinal signature', async () => {
    getSeriesEpisodes.mockResolvedValue([
      {
        Id: 'ep-1',
        ParentIndexNumber: 1,
        IndexNumber: 1,
        MediaSources: [
          {
            Id: 's1',
            MediaStreams: [
              { Type: 'Subtitle', Index: 2, Language: 'eng', Codec: 'ass', DisplayTitle: 'English - ASS', IsExternal: false },
              { Type: 'Subtitle', Index: 3, Language: 'eng', Codec: 'ass', DisplayTitle: 'English - ASS', IsExternal: false },
            ],
          },
        ],
      },
      {
        Id: 'ep-2',
        ParentIndexNumber: 1,
        IndexNumber: 2,
        MediaSources: [
          {
            Id: 's2',
            MediaStreams: [
              { Type: 'Subtitle', Index: 4, Language: 'en', Codec: 'ass', DisplayTitle: 'English - ASS', IsExternal: false },
              { Type: 'Subtitle', Index: 5, Language: 'en', Codec: 'ass', DisplayTitle: 'English - ASS', IsExternal: false },
            ],
          },
        ],
      },
    ]);

    const stateRes = await fetch(
      `${base}/api/subtitles/series-state?seriesJellyfinId=series-dup&season=1`,
      { headers: { Cookie: `${SESSION_COOKIE}=${adminCookie}` } }
    );
    const state = (await stateRes.json()) as {
      tracks: { signature: string; episodeCount: number; hiddenCount: number }[];
    };
    expect(state.tracks).toHaveLength(2);
    const [firstTrack, secondTrack] = state.tracks;
    expect(secondTrack.signature).toBe(`${firstTrack.signature}#2`);

    const hideSecondRes = await fetch(`${base}/api/subtitles/visibility/batch`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${SESSION_COOKIE}=${adminCookie}`,
      },
      body: JSON.stringify({
        seriesJellyfinId: 'series-dup',
        season: 1,
        signature: secondTrack.signature,
        hidden: true,
      }),
    });
    expect(hideSecondRes.status).toBe(200);
    expect(await hideSecondRes.json()).toEqual({ matchedEpisodes: 2, totalEpisodes: 2 });

    expect(subtitleVisibility.isHidden('ep-1', 'emb:2')).toBe(false);
    expect(subtitleVisibility.isHidden('ep-1', 'emb:3')).toBe(true);
    expect(subtitleVisibility.isHidden('ep-2', 'emb:4')).toBe(false);
    expect(subtitleVisibility.isHidden('ep-2', 'emb:5')).toBe(true);

    const afterStateRes = await fetch(
      `${base}/api/subtitles/series-state?seriesJellyfinId=series-dup&season=1`,
      { headers: { Cookie: `${SESSION_COOKIE}=${adminCookie}` } }
    );
    const afterState = (await afterStateRes.json()) as {
      tracks: { signature: string; hiddenCount: number }[];
    };
    expect(afterState.tracks.map((t) => t.hiddenCount)).toEqual([0, 2]);
  });

  it('clears hidden visibility entry when deleting an external subtitle', async () => {
    subtitleVisibility.setHidden('ep-1', 'ext:ep.en.srt', true);
    subtitleVisibility.setHidden('ep-1', 'emb:2', true);

    const delRes = await fetch(`${base}/api/subtitles`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${SESSION_COOKIE}=${adminCookie}`,
      },
      body: JSON.stringify({
        tmdbId: 1920,
        format: 'tv',
        jellyfinItemId: 'ep-1',
        season: 1,
        episode: 1,
        language: 'en',
        forced: false,
        hi: false,
        path: 'C:\\data\\media\\Ep.EN.SRT',
      }),
    });
    expect(delRes.status).toBe(200);
    expect(subtitleVisibility.isHidden('ep-1', 'ext:ep.en.srt')).toBe(false);
    expect(subtitleVisibility.isHidden('ep-1', 'emb:2')).toBe(true);
  });

  it('supports Season 0 across state, search, download, and delete while ignoring blank season params', async () => {
    const stateRes = await fetch(
      `${base}/api/subtitles/state?tmdbId=1920&format=tv&jellyfinItemId=ep-0&season=0&episode=1`,
      { headers: { Cookie: `${SESSION_COOKIE}=${adminCookie}` } }
    );
    expect(stateRes.status).toBe(200);
    expect(getVideoSubtitles).toHaveBeenCalledWith('sonarr', 10, { season: 0, episode: 1 });

    const blankRes = await fetch(
      `${base}/api/subtitles/state?tmdbId=1920&format=tv&jellyfinItemId=ep-m&season=&episode=1`,
      { headers: { Cookie: `${SESSION_COOKIE}=${adminCookie}` } }
    );
    expect(blankRes.status).toBe(200);
    expect(getVideoSubtitles).toHaveBeenLastCalledWith('sonarr', 10, undefined);

    const searchRes = await fetch(
      `${base}/api/subtitles/search?tmdbId=1920&format=tv&jellyfinItemId=ep-0&season=0&episode=1`,
      { headers: { Cookie: `${SESSION_COOKIE}=${adminCookie}` } }
    );
    expect(searchRes.status).toBe(200);
    expect(searchManualSubtitles).toHaveBeenCalledWith('sonarr', 10, { season: 0, episode: 1 });

    const dlRes = await fetch(`${base}/api/subtitles/download`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${SESSION_COOKIE}=${adminCookie}`,
      },
      body: JSON.stringify({
        tmdbId: 1920,
        format: 'tv',
        jellyfinItemId: 'ep-0',
        season: 0,
        episode: 1,
        provider: 'animetosho',
        subtitle: 'abc123',
        hi: false,
        forced: false,
      }),
    });
    expect(dlRes.status).toBe(200);
    expect(downloadManualSubtitle).toHaveBeenCalledWith(
      'sonarr',
      10,
      { season: 0, episode: 1 },
      expect.objectContaining({ provider: 'animetosho', subtitle: 'abc123' })
    );

    const delRes = await fetch(`${base}/api/subtitles`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${SESSION_COOKIE}=${adminCookie}`,
      },
      body: JSON.stringify({
        tmdbId: 1920,
        format: 'tv',
        jellyfinItemId: 'ep-0',
        season: 0,
        episode: 1,
        language: 'en',
        forced: false,
        hi: false,
        path: '/data/media/s00e01.en.srt',
      }),
    });
    expect(delRes.status).toBe(200);
    expect(deleteExternalSubtitle).toHaveBeenCalledWith(
      'sonarr',
      10,
      { season: 0, episode: 1 },
      expect.objectContaining({ path: '/data/media/s00e01.en.srt' })
    );
  });

  it('polls Jellyfin until downloaded subtitle appears and deleted subtitle disappears', async () => {
    const localGetItem = vi.fn();
    const localRefreshItem = vi.fn().mockResolvedValue(undefined);
    const localServer = express();
    localServer.use(express.json());
    localServer.use(cookieParser());
    const localSessions = new SessionStore(dir);
    const localProfiles = new UserProfileStore(dir, { syncplayServer: '' });
    const localAdminCookie = localSessions.create({
      userId: 'admin',
      username: 'admin',
      isAdmin: true,
      jellyfinToken: 'tok-admin',
    }).sessionId;
    const { requireAdmin } = createAuthMiddleware(localSessions, localProfiles);
    localServer.use(
      '/api/subtitles',
      createSubtitlesRoutes({
        bazarr: {
          downloadManualSubtitle: vi.fn().mockResolvedValue(undefined),
          deleteExternalSubtitle: vi.fn().mockResolvedValue(undefined),
        } as unknown as BazarrClient,
        titles: { findExisting: vi.fn().mockResolvedValue({ id: 14 }) } as unknown as ArrTitles,
        jellyfin: {
          getItem: localGetItem,
          refreshItem: localRefreshItem,
        } as unknown as JellyfinClient,
        subtitleVisibility,
        requireAdmin,
        pollIntervalMs: 5,
        downloadWaitMs: 200,
        deleteWaitMs: 200,
      })
    );
    const srv = localServer.listen(0);
    const localBase = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    try {
      const oldSub = {
        Type: 'Subtitle',
        Index: 0,
        Language: 'eng',
        Codec: 'subrip',
        IsExternal: true,
        Path: '/data/media/dune.srt',
      };
      const newSub = {
        Type: 'Subtitle',
        Index: 0,
        Language: 'eng',
        Codec: 'subrip',
        IsExternal: true,
        Path: '/data/media/dune.en.hi.srt',
      };
      localGetItem
        .mockResolvedValueOnce({ Id: 'dune', MediaSources: [{ Id: 'dune', MediaStreams: [oldSub] }] })
        .mockResolvedValueOnce({ Id: 'dune', MediaSources: [{ Id: 'dune', MediaStreams: [oldSub] }] })
        .mockResolvedValueOnce({
          Id: 'dune',
          MediaSources: [{ Id: 'dune', MediaStreams: [newSub, { ...oldSub, Index: 1 }] }],
        });

      const dlRes = await fetch(`${localBase}/api/subtitles/download`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${SESSION_COOKIE}=${localAdminCookie}`,
        },
        body: JSON.stringify({
          tmdbId: 438631,
          format: 'movie',
          jellyfinItemId: 'dune',
          provider: 'opensubtitlescom',
          subtitle: 'sub-hi',
          hi: true,
          forced: false,
        }),
      });
      expect(dlRes.status).toBe(200);
      expect(localGetItem).toHaveBeenCalledTimes(3);
      expect(localRefreshItem).toHaveBeenCalledTimes(1);

      localGetItem.mockReset();
      localRefreshItem.mockClear();
      localGetItem
        .mockResolvedValueOnce({
          Id: 'dune',
          MediaSources: [{ Id: 'dune', MediaStreams: [newSub, { ...oldSub, Index: 1 }] }],
        })
        .mockResolvedValueOnce({
          Id: 'dune',
          MediaSources: [{ Id: 'dune', MediaStreams: [oldSub] }],
        });

      const delRes = await fetch(`${localBase}/api/subtitles`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${SESSION_COOKIE}=${localAdminCookie}`,
        },
        body: JSON.stringify({
          tmdbId: 438631,
          format: 'movie',
          jellyfinItemId: 'dune',
          language: 'en',
          forced: false,
          hi: true,
          path: '/data/media/dune.en.hi.srt',
        }),
      });
      expect(delRes.status).toBe(200);
      expect(localGetItem).toHaveBeenCalledTimes(2);
      expect(localRefreshItem).toHaveBeenCalledTimes(1);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });

  it('caps overwrite wait when an external subtitle with the same forced/hi slot already exists', async () => {
    const localGetItem = vi.fn();
    const localRefreshItem = vi.fn(async () => undefined);
    const localDownload = vi.fn(async () => undefined);
    const localJellyfin = {
      getItem: localGetItem,
      refreshItem: localRefreshItem,
    } as unknown as JellyfinClient;
    const localBazarr = {
      downloadManualSubtitle: localDownload,
    } as unknown as BazarrClient;
    const localTitles = {
      findExisting: vi.fn(async () => ({ id: 9 })),
    } as unknown as ArrTitles;

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-sub-overwrite-'));
    const sessions = new SessionStore(tmpDir);
    const profiles = new UserProfileStore(tmpDir, { syncplayServer: '' });
    const admin = sessions.create({
      userId: 'admin',
      username: 'admin',
      isAdmin: true,
      jellyfinToken: 'jf-admin',
    });
    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use(
      '/api/subtitles',
      createSubtitlesRoutes({
        bazarr: localBazarr,
        titles: localTitles,
        jellyfin: localJellyfin,
        subtitleVisibility: new SubtitleVisibilityStore(tmpDir),
        requireAdmin: createAuthMiddleware(sessions, profiles).requireAdmin,
        pollIntervalMs: 100,
        downloadWaitMs: 10_000,
      })
    );
    const srv = http.createServer(app);
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
    const localBase = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

    try {
      const existingHi = {
        Type: 'Subtitle',
        Index: 0,
        Language: 'eng',
        Codec: 'subrip',
        IsExternal: true,
        IsForced: false,
        IsHearingImpaired: true,
        Path: '/data/media/dune.en.hi.srt',
      };
      localGetItem.mockResolvedValue({
        Id: 'dune',
        MediaSources: [{ Id: 'dune', MediaStreams: [existingHi] }],
      });

      const started = Date.now();
      const res = await fetch(`${localBase}/api/subtitles/download`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${SESSION_COOKIE}=${admin.sessionId}`,
        },
        body: JSON.stringify({
          tmdbId: 438631,
          format: 'movie',
          jellyfinItemId: 'dune',
          provider: 'opensubtitlescom',
          subtitle: 'replacement-hi',
          hi: true,
          forced: false,
        }),
      });
      const elapsedMs = Date.now() - started;

      expect(res.status).toBe(200);
      expect(elapsedMs).toBeGreaterThanOrEqual(2_400);
      expect(elapsedMs).toBeLessThan(4_000);
      expect(localRefreshItem).toHaveBeenCalledTimes(2);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('returns 400 from PATCH /visibility when jellyfinItemId or trackKey is not a string', async () => {
    for (const payload of [
      { jellyfinItemId: 123, trackKey: 'emb:2', hidden: true },
      { jellyfinItemId: 'ep-1', trackKey: ['emb:2'], hidden: true },
      { jellyfinItemId: { id: 'ep-1' }, trackKey: 'emb:2', hidden: false },
    ]) {
      const res = await fetch(`${base}/api/subtitles/visibility`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${SESSION_COOKIE}=${adminCookie}`,
        },
        body: JSON.stringify(payload),
      });
      expect(res.status).toBe(400);
    }
  });
});
