import fs from 'node:fs';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express, { RequestHandler } from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { createAniListRoutes } from '../routes/anilistRoutes.js';
import { AniListClient } from '../services/anilistClient.js';
import { AniListHistory } from '../services/anilistHistory.js';
import { AniListSignIn } from '../services/anilistSignIn.js';
import { Rewatches } from '../services/rewatches.js';
import type { WatchedSaves } from '../services/watchedSaves.js';
import { UserProfileStore } from '../store/userProfileStore.js';
import { SessionRecord } from '../types.js';

const session = (sessionId: string, userId: string) =>
  ({ sessionId, userId, username: userId, isAdmin: false }) as SessionRecord;

describe('Signing in on AniList', () => {
  let dir: string;
  let server: http.Server;
  let base: string;
  let profiles: UserProfileStore;
  let now: number;
  let choice: { anilistSignIn: boolean; appAddress: string };
  let sessions: Map<string, SessionRecord>;
  const trade = vi.fn();

  const visit = (url: string, cookie = '', method = 'GET') =>
    fetch(`${base}${url}`, { method, headers: { cookie }, redirect: 'manual' });

  const start = async (sid: string) => {
    const res = await visit('/api/anilist/sign-in', `yotsuba_session=${sid}`, 'POST');
    const { url } = (await res.json()) as { url: string };
    return new URL(url).searchParams;
  };

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-anilist-sign-in-'));
    profiles = new UserProfileStore(dir, { syncplayServer: 's:1' });
    sessions = new Map([
      ['phone', session('phone', 'u1')],
      ['laptop', session('laptop', 'u1')],
      ['other', session('other', 'u2')],
    ]);
    now = 0;
    choice = { anilistSignIn: true, appAddress: 'https://yotsuba.example.com' };
    trade.mockReset().mockResolvedValue({ access_token: 'secret-token' });

    const app = express();
    app.use(express.json(), cookieParser());
    app.post('/oauth/token', async (req, res) => {
      const answer = (await trade(req.body)) as object | null;
      res.status(answer ? 200 : 400).json(answer ?? { error: 'invalid_request' });
    });
    const requireAuth: RequestHandler = (req, _res, next) => {
      (req as AuthenticatedRequest).session = sessions.get(req.cookies.yotsuba_session as string);
      next();
    };
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    app.use(
      '/api/anilist',
      createAniListRoutes({
        anilist: {
          getViewer: async () => ({ id: 1, name: 'mika' }),
        } as unknown as AniListClient,
        profiles,
        history: { forgetList: () => {} } as unknown as AniListHistory,
        rewatches: { forgetEntries: () => {} } as unknown as Rewatches,
        saves: { sendNow: () => {} } as unknown as WatchedSaves,
        finder: { find: async () => [] } as unknown as Parameters<typeof createAniListRoutes>[0]['finder'],
        sessions: { get: (id) => sessions.get(id ?? '') ?? null },
        signIn: new AniListSignIn({
          getClient: () => ({ anilistClientId: '7', anilistClientSecret: 'shh' }),
          getChoice: () => choice,
          api: `${base}/oauth`,
          now: () => now,
        }),
        requireAuth,
        getClientId: () => '7',
      })
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('connects right away in the browser that is signed in, and answers once', async () => {
    const asked = await start('phone');
    expect(Object.fromEntries(asked)).toMatchObject({
      client_id: '7',
      response_type: 'code',
      redirect_uri: 'https://yotsuba.example.com/api/anilist/return',
    });

    const back = `/api/anilist/return?code=c1&state=${asked.get('state')}`;
    const res = await visit(back, 'yotsuba_session=laptop');
    expect(res.headers.get('location')).toBe('/settings/anilist');
    expect(trade).toHaveBeenCalledWith({
      grant_type: 'authorization_code',
      client_id: '7',
      client_secret: 'shh',
      redirect_uri: 'https://yotsuba.example.com/api/anilist/return',
      code: 'c1',
    });
    expect(profiles.getPrefs('u1')).toMatchObject({
      anilistConnected: true,
      anilistUsername: 'mika',
      anilistToken: 'secret-token',
    });

    const again = await visit(back, 'yotsuba_session=phone');
    expect(again.headers.get('location')).toBe('/connect-anilist?problem=expired');
    expect(trade).toHaveBeenCalledTimes(1);
  });

  it('asks first in any other browser, and tells whose account it is for', async () => {
    const state = (await start('phone')).get('state');
    const res = await visit(`/api/anilist/return?code=c&state=${state}`, 'yotsuba_session=other');
    expect(res.headers.get('location')).toBe('/connect-anilist');
    expect(profiles.getPrefs('u1').anilistConnected).toBeFalsy();
    expect(profiles.getPrefs('u2').anilistConnected).toBeFalsy();

    const ticket = res.headers.getSetCookie()[0].split(';')[0];
    expect(await (await visit('/api/anilist/waiting', ticket)).json()).toEqual({
      anilistName: 'mika',
      username: 'u1',
    });
    expect((await visit('/api/anilist/waiting', '', 'POST')).status).toBe(404);
    expect((await visit('/api/anilist/waiting', ticket, 'POST')).status).toBe(200);
    expect(profiles.getPrefs('u1')).toMatchObject({ anilistToken: 'secret-token' });
    expect((await visit('/api/anilist/waiting', ticket, 'POST')).status).toBe(404);
  });

  it('refuses answers nobody asked for, late ones, and those of someone who signed out', async () => {
    const goBack = async (state: string | null) =>
      (
        await visit(`/api/anilist/return?code=c&state=${state}`, 'yotsuba_session=phone')
      ).headers.get('location');
    expect(await goBack('made-up')).toBe('/connect-anilist?problem=expired');

    const late = (await start('phone')).get('state');
    now += 16 * 60_000;
    expect(await goBack(late)).toBe('/connect-anilist?problem=expired');

    const signedOut = (await start('phone')).get('state');
    sessions.delete('phone');
    expect(await goBack(signedOut)).toBe('/connect-anilist?problem=expired');
    expect(trade).not.toHaveBeenCalled();
  });

  it('goes back to Settings after a no on AniList, and says when AniList refuses', async () => {
    const denied = (await start('phone')).get('state');
    const no = await visit(
      `/api/anilist/return?error=access_denied&state=${denied}`,
      'yotsuba_session=phone'
    );
    expect(no.headers.get('location')).toBe('/settings/anilist');

    vi.spyOn(console, 'warn').mockImplementation(() => {});
    trade.mockResolvedValue(null);
    const state = (await start('phone')).get('state');
    const res = await visit(`/api/anilist/return?code=c&state=${state}`, 'yotsuba_session=phone');
    expect(res.headers.get('location')).toBe('/connect-anilist?problem=failed');
    expect(profiles.getPrefs('u1').anilistConnected).toBeFalsy();
  });

  it('is off until the host chose it', async () => {
    choice = { anilistSignIn: false, appAddress: 'https://yotsuba.example.com' };
    const cookie = 'yotsuba_session=phone';
    expect((await visit('/api/anilist/sign-in', cookie, 'POST')).status).toBe(409);
    expect(await (await visit('/api/anilist/config', cookie)).json()).toMatchObject({
      username: null,
      signsIn: false,
    });
  });
});
