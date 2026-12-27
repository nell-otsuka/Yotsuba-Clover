import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Request, Response } from 'express';
import { createAuthMiddleware, SESSION_COOKIE } from '../middleware/auth.js';
import { JellyfinClient } from '../services/jellyfinClient.js';
import { SESSION_TTL_MS, SessionStore } from '../store/sessionStore.js';
import { UserProfileStore } from '../store/userProfileStore.js';

const tempDirs: string[] = [];

function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-sessions-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.useRealTimers();
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('SessionStore', () => {
  it('expires sessions after 30 days on get()', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const dir = makeTempDir();
    const store = new SessionStore(dir);
    const created = store.create({
      userId: 'User-1',
      username: 'Mika',
      isAdmin: false,
      jellyfinToken: 'tok-1',
    });

    expect(store.get(created.sessionId)?.userId).toBe('user1');
    vi.advanceTimersByTime(SESSION_TTL_MS + 1000);
    expect(store.get(created.sessionId)).toBeNull();
  });

  it('prunes expired sessions on load() and create()', () => {
    vi.useFakeTimers();
    const now = new Date('2026-03-01T00:00:00Z');
    vi.setSystemTime(now);
    const dir = makeTempDir();
    const oldDate = new Date(now.getTime() - SESSION_TTL_MS - 60_000).toISOString();
    fs.writeFileSync(
      path.join(dir, 'sessions.json'),
      JSON.stringify({
        expired: {
          sessionId: 'expired',
          userId: 'OLD-1',
          username: 'Old',
          isAdmin: false,
          jellyfinToken: 'tok-old',
          createdAt: oldDate,
        },
        active: {
          sessionId: 'active',
          userId: 'ACT-1',
          username: 'Act',
          isAdmin: false,
          jellyfinToken: 'tok-act',
          createdAt: now.toISOString(),
        },
      })
    );

    const store = new SessionStore(dir);
    expect(store.get('expired')).toBeNull();
    expect(store.get('active')?.userId).toBe('act1');

    const persisted = JSON.parse(fs.readFileSync(path.join(dir, 'sessions.json'), 'utf8')) as Record<
      string,
      unknown
    >;
    expect(Object.keys(persisted)).toEqual(['active']);

    // Also prune on create()
    vi.advanceTimersByTime(SESSION_TTL_MS + 1000);
    const fresh = store.create({
      userId: 'NEW-1',
      username: 'New',
      isAdmin: false,
      jellyfinToken: 'tok-new',
    });
    const afterCreate = JSON.parse(
      fs.readFileSync(path.join(dir, 'sessions.json'), 'utf8')
    ) as Record<string, unknown>;
    expect(Object.keys(afterCreate)).toEqual([fresh.sessionId]);
  });

  it('revokes and updates admin flag across normalized user ids', () => {
    const dir = makeTempDir();
    const store = new SessionStore(dir);
    const s1 = store.create({
      userId: '0F8FAD5B-D9CB-469F-A165-70867728950E',
      username: 'Mika',
      isAdmin: false,
      jellyfinToken: 't1',
    });
    const s2 = store.create({
      userId: '0f8fad5bd9cb469fa16570867728950e',
      username: 'Mika',
      isAdmin: false,
      jellyfinToken: 't2',
    });
    const other = store.create({
      userId: 'other-user',
      username: 'Other',
      isAdmin: false,
      jellyfinToken: 't3',
    });

    store.updateUserAdminFlag('0f8fad5b-d9cb-469f-a165-70867728950e', true);
    expect(store.get(s1.sessionId)?.isAdmin).toBe(true);
    expect(store.get(s2.sessionId)?.isAdmin).toBe(true);
    expect(store.get(other.sessionId)?.isAdmin).toBe(false);

    store.revokeUser('0F8FAD5BD9CB469FA16570867728950E');
    expect(store.get(s1.sessionId)).toBeNull();
    expect(store.get(s2.sessionId)).toBeNull();
    expect(store.get(other.sessionId)).not.toBeNull();
  });

  it('persists revalidated admin role changes to disk for single-session users', async () => {
    vi.useFakeTimers();
    const start = new Date('2026-04-01T00:00:00Z');
    vi.setSystemTime(start);
    const dir = makeTempDir();
    const store = new SessionStore(dir);
    const profiles = new UserProfileStore(dir, { syncplayServer: '' });
    const created = store.create({
      userId: 'single-user',
      username: 'Mika',
      isAdmin: false,
      jellyfinToken: 'tok-1',
    });

    vi.advanceTimersByTime(65_000);
    const jellyfin = {
      getUser: vi.fn(async () => ({
        Id: 'single-user',
        Name: 'Mika',
        Policy: { IsAdministrator: true },
      })),
    } as unknown as JellyfinClient;

    const { requireAdmin } = createAuthMiddleware(store, profiles, jellyfin);
    const req = { cookies: { [SESSION_COOKIE]: created.sessionId } } as unknown as Request;
    const res = {
      clearCookie: vi.fn(),
      status: vi.fn().mockReturnThis(),
      json: vi.fn(),
    } as unknown as Response;
    const next = vi.fn();

    await requireAdmin(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);

    const reloaded = new SessionStore(dir);
    expect(reloaded.get(created.sessionId)?.isAdmin).toBe(true);
  });

  it('asks Jellyfin once for many requests, and nobody waits again when it does not answer', async () => {
    const dir = makeTempDir();
    const store = new SessionStore(dir);
    const session = store.create({
      userId: 'user1',
      username: 'Mika',
      isAdmin: false,
      jellyfinToken: 'tok',
    });
    session.createdAt = new Date(Date.now() - 5 * 60_000).toISOString();
    const getUser = vi.fn(async () => {
      throw new Error('timeout');
    });
    const { requireAuth } = createAuthMiddleware(
      store,
      new UserProfileStore(dir, {} as never),
      { getUser } as unknown as JellyfinClient
    );
    const next = vi.fn();
    const ask = () =>
      requireAuth(
        { cookies: { [SESSION_COOKIE]: session.sessionId } } as unknown as Request,
        {} as Response,
        next
      );
    await Promise.all([ask(), ask(), ask()]);
    await ask();
    expect(next).toHaveBeenCalledTimes(4);
    expect(getUser).toHaveBeenCalledOnce();
  });
});
