import fs from 'node:fs';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAuthMiddleware, SESSION_COOKIE } from '../middleware/auth.js';
import { createSubtitlesRoutes } from '../routes/subtitlesRoutes.js';
import { BazarrClient } from '../services/bazarrClient.js';
import { ArrTitles } from '../services/downloads/arrTitles.js';
import { JellyfinClient } from '../services/jellyfinClient.js';
import { SessionStore } from '../store/sessionStore.js';
import { subtitleTrackKey, SubtitleVisibilityStore } from '../store/subtitleVisibilityStore.js';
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

  it('builds stable keys for embedded and external streams', () => {
    expect(subtitleTrackKey({ Index: 4, IsExternal: false })).toBe('emb:4');
    expect(
      subtitleTrackKey({ Index: 9, IsExternal: true, Path: '/data/media/tv/Show/S01E01.en.srt' })
    ).toBe('ext:s01e01.en.srt');
  });
});

describe('subtitles manager routes', () => {
  let dir: string;
  let server: http.Server;
  let base: string;
  let adminCookie: string;
  let memberCookie: string;
  const downloadManualSubtitle = vi.fn().mockResolvedValue(undefined);
  const deleteExternalSubtitle = vi.fn().mockResolvedValue(undefined);
  const refreshItem = vi.fn().mockResolvedValue(undefined);

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-subroutes-'));
    const sessions = new SessionStore(dir);
    const profiles = new UserProfileStore(dir, { syncplayServer: '' });
    const subtitleVisibility = new SubtitleVisibilityStore(dir);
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
      getVideoSubtitles: vi.fn().mockResolvedValue({
        episodeId: 55,
        subtitles: [
          { code2: 'en', name: 'English', forced: false, hi: false, path: '/data/media/ep.en.srt', embedded: false },
        ],
      }),
      searchManualSubtitles: vi.fn().mockResolvedValue([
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

    const jellyfin = {
      getItem: vi.fn().mockResolvedValue({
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
      }),
      getSeriesEpisodes: vi.fn().mockResolvedValue([
        {
          Id: 'ep-1',
          ParentIndexNumber: 1,
          IndexNumber: 1,
          MediaSources: [
            {
              Id: 's1',
              MediaStreams: [
                { Type: 'Subtitle', Index: 2, Language: 'eng', Codec: 'ass', DisplayTitle: 'English - ASS', IsExternal: false },
                { Type: 'Subtitle', Index: 3, Language: 'eng', Codec: 'ass', DisplayTitle: 'Honorifics - English - ASS', IsExternal: false },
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
                { Type: 'Subtitle', Index: 4, Language: 'eng', Codec: 'ass', DisplayTitle: 'Honorifics - English - ASS', IsExternal: false },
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
                { Type: 'Subtitle', Index: 2, Language: 'eng', Codec: 'ass', DisplayTitle: 'Honorifics - English - ASS', IsExternal: false },
              ],
            },
          ],
        },
      ]),
      refreshItem,
    } as unknown as JellyfinClient;

    const { requireAdmin } = createAuthMiddleware(sessions, profiles);
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use(
      '/api/subtitles',
      createSubtitlesRoutes({ bazarr, titles, jellyfin, subtitleVisibility, requireAdmin })
    );
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(dir, { recursive: true, force: true });
    downloadManualSubtitle.mockClear();
    deleteExternalSubtitle.mockClear();
    refreshItem.mockClear();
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
    expect(await allRes.json()).toEqual({ matchedEpisodes: 3, totalEpisodes: 3 });
  });
});
