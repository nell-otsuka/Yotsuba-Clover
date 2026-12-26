import http from 'node:http';
import { AddressInfo } from 'node:net';
import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAuthRoutes } from '../routes/authRoutes.js';

describe('Saying where Jellyfin is before anyone signed in', () => {
  let server: http.Server;
  const save = vi.fn(async () => {});

  const start = async (state: { done?: boolean; used?: boolean; answers?: boolean }) => {
    save.mockClear();
    const app = express().use(express.json());
    app.use(
      createAuthRoutes({
        jellyfin: { ping: async () => Boolean(state.answers) },
        sessions: { wasUsed: Boolean(state.used) },
        setup: {
          isDone: () => Boolean(state.done),
          services: { save, find: async () => [{ id: 'jellyfin', address: 'http://nearby:8096' }] },
        },
      } as never)
    );
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/setup`;
    const put = await fetch(url, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address: 'http://typed:8096', apiKey: 'ignored' }),
    });
    return { status: put.status, setup: await (await fetch(url)).json() };
  };

  afterEach(() => {
    server.close();
  });

  it('is open on a new server that cannot reach Jellyfin', async () => {
    const { status, setup } = await start({});
    expect(status).toBe(200);
    expect(save).toHaveBeenCalledWith('jellyfin', { address: 'http://typed:8096' });
    expect(setup).toEqual({ isNew: true, needsJellyfin: true, found: 'http://nearby:8096' });
  });

  it.each([
    ['the first setup is done', { done: true }],
    ['someone signed in before', { used: true }],
    ['Jellyfin answers', { answers: true }],
  ])('is closed once %s', async (_name, state) => {
    const { status, setup } = await start(state);
    expect(status).toBe(403);
    expect(save).not.toHaveBeenCalled();
    expect(setup).toMatchObject({ needsJellyfin: false, found: '' });
  });
});
