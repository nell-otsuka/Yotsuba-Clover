import http from 'node:http';
import { AddressInfo } from 'node:net';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAuthRoutes } from '../routes/authRoutes.js';
import { JellyfinError } from '../services/jellyfinClient.js';

describe('Password guessing', () => {
  let server: http.Server;
  const authenticateByName = vi.fn();

  const signIn = (username: string) =>
    fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username, password: 'guess' }),
    });

  beforeEach(async () => {
    authenticateByName.mockReset().mockRejectedValue(new JellyfinError('Wrong password', 401));
    const app = express()
      .use(express.json())
      .use(createAuthRoutes({ jellyfin: { authenticateByName } } as never));
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
  });

  afterEach(() => {
    vi.useRealTimers();
    server.close();
  });

  it('pauses one name after 10 wrong tries, even when they arrive at once', async () => {
    const answers = await Promise.all(
      Array.from({ length: 14 }, (_, i) => signIn(i % 2 ? 'Alice' : ' alice '))
    );
    expect(answers.filter((answer) => answer.status === 401)).toHaveLength(10);
    expect(answers.filter((answer) => answer.status === 429)).toHaveLength(4);
    expect(authenticateByName).toHaveBeenCalledTimes(10);
    expect((await signIn('bob')).status).toBe(401);
  });

  it('opens again after 15 minutes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    for (let i = 0; i < 10; i += 1) await signIn('alice');
    const paused = await signIn('alice');
    expect(paused.status).toBe(429);
    expect(paused.headers.get('retry-after')).toBe('900');
    vi.setSystemTime(Date.now() + 15 * 60 * 1000);
    expect((await signIn('alice')).status).toBe(401);
  });

  it('does not count tries while the media server is away', async () => {
    authenticateByName.mockRejectedValue(new Error('offline'));
    for (let i = 0; i < 12; i += 1) expect((await signIn('alice')).status).toBe(503);
  });
});
