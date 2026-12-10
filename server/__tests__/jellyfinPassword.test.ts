import { afterEach, describe, expect, it, vi } from 'vitest';
import { JellyfinClient } from '../services/jellyfinClient.js';

describe('JellyfinClient password management', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('calls POST /Users/Password with CurrentPw and NewPw on self change', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 204 }));

    const client = new JellyfinClient('http://127.0.0.1:8096');
    await client.changePassword('user-123', 'tok-abc', 'old-pass', 'new-pass');

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('http://127.0.0.1:8096/Users/Password?userId=user-123');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({
      CurrentPw: 'old-pass',
      NewPw: 'new-pass',
    });
  });

  it('throws friendly error when current password is rejected by Jellyfin', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 403 }));

    const client = new JellyfinClient('http://127.0.0.1:8096');
    await expect(
      client.changePassword('user-123', 'tok-abc', 'wrong', 'new-pass')
    ).rejects.toThrow('Current password is incorrect');
  });

  it('resets and sets a new password in two steps for admin reset', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 204 }));

    const client = new JellyfinClient('http://127.0.0.1:8096');
    await client.resetPassword('admin-tok', 'watcher-9', 'temp1234');

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchSpy.mock.calls[0][1]?.body))).toEqual({
      ResetPassword: true,
    });
    expect(JSON.parse(String(fetchSpy.mock.calls[1][1]?.body))).toEqual({
      CurrentPw: '',
      NewPw: 'temp1234',
    });
  });
});
