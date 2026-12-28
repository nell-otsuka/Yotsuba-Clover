import http from 'node:http';
import { AddressInfo } from 'node:net';
import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAuthRoutes } from '../routes/authRoutes.js';
import { JellyfinClient } from '../services/jellyfinClient.js';
import { SessionStore } from '../store/sessionStore.js';
import { UserProfileStore } from '../store/userProfileStore.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('new accounts', () => {
  const setup = (isHidden: boolean, policyStatus = 204) => {
    const policies: unknown[] = [];
    const user = { Id: 'u1', Name: 'Mika', Policy: { IsHidden: isHidden, EnableAllFolders: true } };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (!String(url).endsWith('/Policy')) return Response.json(user);
      policies.push(JSON.parse(String(init?.body)));
      return new Response(null, { status: policyStatus });
    });
    return { policies, create: () => new JellyfinClient('http://jf.test').createUser('t', 'Mika', 'pw') };
  };

  it('are hidden from the Jellyfin login screen without losing other settings', async () => {
    const { policies, create } = setup(false);
    expect((await create()).Policy?.IsHidden).toBe(true);
    expect(policies).toEqual([{ IsHidden: true, EnableAllFolders: true }]);
  });

  it('are left alone when Jellyfin already hides them', async () => {
    const { policies, create } = setup(true);
    await create();
    expect(policies).toEqual([]);
  });

  it('are still reported as created when hiding fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { create } = setup(false, 500);
    expect((await create()).Id).toBe('u1');
    expect(warn).toHaveBeenCalledOnce();
  });

  it('say in plain words why Jellyfin did not make them', async () => {
    const create = () => new JellyfinClient('http://jf.test').createUser('t', 'Mika', 'pw');
    const answer = vi.spyOn(globalThis, 'fetch');
    answer.mockResolvedValueOnce(
      new Response("A user with the name 'Mika' already exists.", { status: 400 })
    );
    await expect(create()).rejects.toThrow('There already is an account called Mika');
    answer.mockResolvedValueOnce(new Response('Error processing request.', { status: 500 }));
    await expect(create()).rejects.toThrow('Jellyfin did not accept this account');
    answer.mockRejectedValueOnce(new TypeError('fetch failed'));
    await expect(create()).rejects.toThrow('Jellyfin does not answer');
  });
});

describe('sign-in page', () => {
  it('has no public list of account names', async () => {
    const getPublicUsers = vi.fn(async () => [{ Id: 'u1', Name: 'Mika' }]);
    const app = express();
    app.use(
      '/api/auth',
      createAuthRoutes({
        jellyfin: { getPublicUsers } as unknown as JellyfinClient,
        sessions: {} as SessionStore,
        profiles: {} as UserProfileStore,
        readHost: async () => ({
          services: [],
          categories: [],
          collections: [],
          subtitleLanguage: { code: 'en', name: 'English', codes: [] },
          setupDone: true,
        }),
      })
    );
    const server = http.createServer(app).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/api/auth/public-users`);
    expect(res.status).toBe(404);
    expect(getPublicUsers).not.toHaveBeenCalled();
    await new Promise((resolve) => server.close(resolve));
  });
});
