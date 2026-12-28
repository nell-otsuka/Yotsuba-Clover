import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { shutDown } from '../index.js';

describe('shutDown', () => {
  let server: http.Server;
  afterEach(() => server.closeAllConnections());

  async function start(handler: http.RequestListener): Promise<string> {
    server = http.createServer(handler).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  it('ends in time while a video is still open', async () => {
    const url = await start((_req, res) => void res.write('start'));
    const res = await fetch(url);
    const cleanup = vi.fn();
    const exit = vi.fn();
    shutDown(server, cleanup, exit, 50);
    expect(cleanup).toHaveBeenCalledOnce();
    expect(exit).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(exit).toHaveBeenCalledOnce());
    await res.body?.cancel();
  });

  it('ends right away when only unused connections are open', async () => {
    const url = await start((_req, res) => res.end('ok'));
    await (await fetch(url)).text();
    const exit = vi.fn();
    shutDown(server, () => {}, exit, 60_000);
    await vi.waitFor(() => expect(exit).toHaveBeenCalledOnce());
  });
});
