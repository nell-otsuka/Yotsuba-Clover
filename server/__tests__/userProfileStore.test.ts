import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { UserProfileStore } from '../store/userProfileStore.js';

const tmpDirs: string[] = [];

function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mieru-store-'));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('UserProfileStore', () => {
  const defaults = {
    syncplayServer: 'example.ts.net:8999',
    syncplayRoom: 'Watch Party',
    defaultMpvPath: 'C:\\MPV\\mpv.exe',
    defaultSyncplayPath: 'C:\\Syncplay\\Syncplay.exe',
  };

  it('persists custom display names and accent colors across reloads', () => {
    const dir = makeTmpDir();
    const store1 = new UserProfileStore(dir, defaults);

    store1.updatePrefs('u-1', true, { displayName: 'Alice ✦', accent: 'sakura' });

    const store2 = new UserProfileStore(dir, defaults);
    const hydrated = store2.hydrate({
      Id: 'u-1',
      Name: 'Alice',
      PrimaryImageTag: 'abc123',
      Policy: { IsAdministrator: true },
    });

    expect(hydrated.displayName).toBe('Alice ✦');
    expect(hydrated.username).toBe('Alice');
    expect(hydrated.accent).toBe('sakura');
    expect(hydrated.role).toBe('admin');
    expect(hydrated.avatarUrl).toBe('/api/users/avatar/u-1?tag=abc123');
    expect(hydrated.mpvPath).toBe('C:\\MPV\\mpv.exe');
  });

  it('assigns member role and blank local paths to non-admin Jellyfin users', () => {
    const dir = makeTmpDir();
    const store = new UserProfileStore(dir, defaults);
    const member = store.hydrate({
      Id: 'u-2',
      Name: 'Mika',
      Policy: { IsAdministrator: false },
    });

    expect(member.role).toBe('member');
    expect(member.mpvPath).toBe('');
    expect(member.syncplayPath).toBe('');
    expect(member.autoApproveRequests).toBe(false);
  });

  it('hydrates a stored moderator role across reloads', () => {
    const dir = makeTmpDir();
    new UserProfileStore(dir, defaults).setRole('u-3', 'moderator');

    const store = new UserProfileStore(dir, defaults);
    const hydrated = store.hydrate({ Id: 'u-3', Name: 'Sayaka', Policy: {} });

    expect(hydrated.role).toBe('moderator');
    expect(hydrated.autoApproveRequests).toBe(false);
    expect(hydrated.mpvPath).toBe('');
  });

  it('always treats a Jellyfin administrator as admin regardless of stored role', () => {
    const store = new UserProfileStore(makeTmpDir(), defaults);
    store.setRole('u-4', 'moderator');

    const hydrated = store.hydrate({ Id: 'u-4', Name: 'Homura', Policy: { IsAdministrator: true } });

    expect(hydrated.role).toBe('admin');
    expect(hydrated.mpvPath).toBe('C:\\MPV\\mpv.exe');
  });

  it('keeps existing preferences when the role changes', () => {
    const store = new UserProfileStore(makeTmpDir(), defaults);
    store.updatePrefs('u-5', false, { accent: 'ice' });
    store.setRole('u-5', 'moderator');
    store.updatePrefs('u-5', false, { autoNext: false });

    const prefs = store.getPrefs('u-5', false);
    expect(prefs).toMatchObject({ role: 'moderator', accent: 'ice', autoNext: false });
  });
});
