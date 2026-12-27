import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { UserProfileStore } from '../store/userProfileStore.js';

const tempDirs: string[] = [];

function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-profiles-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('UserProfileStore', () => {
  it('keeps the choice saved under the old skip setting name', () => {
    const dir = makeTempDir();
    fs.writeFileSync(
      path.join(dir, 'users.json'),
      JSON.stringify({ 'user-1': { autoSkipIntro: false }, 'user-2': {} })
    );
    const store = new UserProfileStore(dir, { syncplayServer: 's:1' });

    expect(store.getPrefs('user-1').autoSkipSegments).toBe(false);
    expect('autoSkipIntro' in store.getPrefs('user-1')).toBe(false);
    expect(store.getPrefs('user-2').autoSkipSegments).toBe(true);
    expect(store.getPrefs('user-2').skipRecaps).toBe(false);
  });

  it('defaults skipRecaps to false and sanitizes non-boolean saved values', () => {
    const dir = makeTempDir();
    fs.writeFileSync(
      path.join(dir, 'users.json'),
      JSON.stringify({ 'user-1': { skipRecaps: true }, 'user-2': { skipRecaps: 'yes' } })
    );
    const store = new UserProfileStore(dir, { syncplayServer: 's:1' });
    expect(store.getPrefs('user-1').skipRecaps).toBe(true);
    expect(store.hydrate({ Id: 'user-1', Name: 'Mika', Policy: {} }).skipRecaps).toBe(true);
    expect(store.getPrefs('user-2').skipRecaps).toBe(false);
    expect(store.getPrefs('user-3').skipRecaps).toBe(false);
  });

  it('uses the Syncplay server of the host when someone clears their own', () => {
    const store = new UserProfileStore(makeTempDir(), { syncplayServer: 's:1' });
    store.updatePrefs('user-1', { syncplayServer: 'other:2' });
    expect(store.getPrefs('user-1').syncplayServer).toBe('other:2');
    store.updatePrefs('user-1', { syncplayServer: '' });
    expect(store.getPrefs('user-1').syncplayServer).toBe('s:1');
  });

  it('turns AniList off for everyone while the server has none, and back on afterwards', () => {
    const host = { syncplayServer: '', anilistClientId: '1' };
    const store = new UserProfileStore(makeTempDir(), host);
    store.updatePrefs('user-1', { anilistConnected: true, anilistToken: 'test-token' });
    host.anilistClientId = '';
    store.updatePrefs('user-1', { accent: 'crimson' });
    expect(store.getPrefs('user-1')).toMatchObject({ anilistConnected: false });
    expect(store.getPrefs('user-1').anilistToken).toBeUndefined();
    host.anilistClientId = '1';
    expect(store.getPrefs('user-1')).toMatchObject({ anilistConnected: true });
  });

  it('remembers when a title left Continue Watching, and forgets the oldest', () => {
    const store = new UserProfileStore(makeTempDir(), { syncplayServer: '' });
    const leftTitles = Object.fromEntries(
      Array.from({ length: 500 }, (_, i) => [`old-${i}`, new Date(i * 1000).toISOString()])
    );
    store.updatePrefs('user-1', { leftTitles });
    store.leaveTitle('user-1', 'show');
    const left = store.getLeftTitles('user-1');
    expect(Object.keys(left)).toHaveLength(500);
    expect(left.show).toBeTruthy();
    expect(left['old-0']).toBeUndefined();
  });

  it('keeps subtitle settings and falls back from bad saved values', () => {
    const dir = makeTempDir();
    const store = new UserProfileStore(dir, { syncplayServer: 's:1' });

    expect(store.getPrefs('user-1').subtitleSize).toBe('normal');
    expect(store.getPrefs('user-1').subtitleHonorifics).toBe(true);

    store.updatePrefs('user-1', { subtitleSize: 'xlarge', subtitleHonorifics: false });
    const saved = store.hydrate({ Id: 'user-1', Name: 'Mika', Policy: {} });
    expect(saved.subtitleSize).toBe('xlarge');
    expect(saved.subtitleHonorifics).toBe(false);

    store.updatePrefs('user-1', {
      subtitleSize: 'huge',
      subtitleHonorifics: 'no',
    } as unknown as Parameters<UserProfileStore['updatePrefs']>[1]);
    expect(store.getPrefs('user-1').subtitleSize).toBe('normal');
    expect(store.getPrefs('user-1').subtitleHonorifics).toBe(true);
  });

  it('loads legacy profiles containing defaultTab without failing and omits it from prefs', () => {
    const dir = makeTempDir();
    fs.writeFileSync(
      path.join(dir, 'users.json'),
      JSON.stringify({
        'user-1': {
          accent: 'crimson',
          defaultTab: 'movies',
          detailBackdrop: false,
          syncplayEnabled: false,
        },
      })
    );

    const store = new UserProfileStore(dir, {
      syncplayServer: 'syncplay.pl:8999',
    });

    const prefs = store.getPrefs('user-1');
    expect(prefs.accent).toBe('crimson');
    expect(prefs.detailBackdrop).toBe(false);
    expect(prefs.syncplayEnabled).toBe(false);
    expect('defaultTab' in prefs).toBe(false);

    const hydrated = store.hydrate({
      Id: 'user-1',
      Name: 'Mika',
      Policy: { IsAdministrator: true },
    });
    expect(hydrated.accent).toBe('crimson');
    expect('defaultTab' in hydrated).toBe(false);

    // Updating another field strips the legacy defaultTab key on disk
    store.updatePrefs('user-1', { accent: 'ice' });
    const persisted = JSON.parse(fs.readFileSync(path.join(dir, 'users.json'), 'utf8')) as Record<
      string,
      Record<string, unknown>
    >;
    expect(persisted['user1'].accent).toBe('ice');
    expect('defaultTab' in persisted['user1']).toBe(false);
    expect('syncplayServer' in persisted['user1']).toBe(false);
  });

  it('strips legacy anilistThresholdPct from loaded prefs, hydrated user, and disk on save', () => {
    const dir = makeTempDir();
    fs.writeFileSync(
      path.join(dir, 'users.json'),
      JSON.stringify({
        'user-1': {
          anilistAutoSync: true,
          anilistThresholdPct: 75,
        },
      })
    );

    const store = new UserProfileStore(dir, { syncplayServer: 's:1' });
    const prefs = store.getPrefs('user-1');
    expect(prefs.anilistAutoSync).toBe(true);
    expect('anilistThresholdPct' in prefs).toBe(false);

    const hydrated = store.hydrate({ Id: 'user-1', Name: 'Mika', Policy: {} });
    expect('anilistThresholdPct' in hydrated).toBe(false);

    store.updatePrefs('user-1', { anilistAutoSync: false });
    const persisted = JSON.parse(fs.readFileSync(path.join(dir, 'users.json'), 'utf8')) as Record<
      string,
      Record<string, unknown>
    >;
    expect('anilistThresholdPct' in persisted['user1']).toBe(false);
    expect(persisted['user1'].anilistAutoSync).toBe(false);
  });

  it('normalizes user ids and only persists explicit overrides', () => {
    const dir = makeTempDir();
    const store = new UserProfileStore(dir, { syncplayServer: 'syncplay.example:8999' });

    const idWithDashes = '0F8FAD5B-D9CB-469F-A165-70867728950E';
    const compact = idWithDashes.replace(/-/g, '').toLowerCase();

    store.updatePrefs(idWithDashes, { accent: 'sakura' });
    expect(store.getPrefs(compact).accent).toBe('sakura');
    expect(store.getPrefs(compact).syncplayServer).toBe('syncplay.example:8999');

    const persisted = JSON.parse(fs.readFileSync(path.join(dir, 'users.json'), 'utf8')) as Record<
      string,
      Record<string, unknown>
    >;
    expect(persisted[compact]).toEqual({ accent: 'sakura' });
    expect(Object.keys(persisted)).toEqual([compact]);

    // Changing the server default reflects for users who did not override syncplayServer
    const restarted = new UserProfileStore(dir, { syncplayServer: 'new.example:9000' });
    expect(restarted.getPrefs(idWithDashes).syncplayServer).toBe('new.example:9000');

    // Prototype property names never leak as roles or prefs
    expect(restarted.getRole('__proto__', false)).toBe('member');
    expect(restarted.getRole('constructor', false)).toBe('member');
  });

  it('normalizes role lookup and deletion across id formats', () => {
    const dir = makeTempDir();
    const store = new UserProfileStore(dir, { syncplayServer: 's:1' });

    store.setRole('ABC-DEF-123', 'moderator');
    expect(store.getRole('abcdef123', false)).toBe('moderator');
    store.deletePrefs('abc-def-123');
    expect(store.getRole('ABCDEF123', false)).toBe('member');
  });

  it('persists chat and syncplay room preferences per user and omits dead fields', () => {
    const dir = makeTempDir();
    const store = new UserProfileStore(dir, { syncplayServer: 's:1' });

    const defaults = store.hydrate({ Id: 'user-1', Name: 'Mika', Policy: { IsAdministrator: true } });
    expect(defaults.chatPopupModes).toEqual({
      fullscreen: true,
      cinema: true,
      normal: false,
      maxMessages: 3,
    });
    expect(defaults.chatSound).toBe(true);
    expect(defaults.chatSoundVolume).toBe(60);
    expect(defaults.lastSyncplayRoom).toBeUndefined();
    expect('autoApproveRequests' in defaults).toBe(false);
    expect('allowedCategories' in defaults).toBe(false);

    store.updatePrefs('user-1', {
      chatPopupModes: { fullscreen: false, cinema: true, normal: true, maxMessages: 6 },
      chatSound: false,
      chatSoundVolume: 42,
      lastSyncplayRoom: 'Anime Night',
    });

    const user1 = store.hydrate({ Id: 'user-1', Name: 'Mika', Policy: {} });
    const user2 = store.hydrate({ Id: 'user-2', Name: 'Mika', Policy: {} });
    expect(user1.chatPopupModes).toEqual({
      fullscreen: false,
      cinema: true,
      normal: true,
      maxMessages: 6,
    });
    expect(user1.chatSound).toBe(false);
    expect(user1.chatSoundVolume).toBe(42);
    expect(user1.lastSyncplayRoom).toBe('Anime Night');

    // User 2 keeps independent defaults
    expect(user2.chatPopupModes).toEqual({
      fullscreen: true,
      cinema: true,
      normal: false,
      maxMessages: 3,
    });
    expect(user2.chatSound).toBe(true);
    expect(user2.chatSoundVolume).toBe(60);
    expect(user2.lastSyncplayRoom).toBeUndefined();
  });

  it('normalizes malformed chat preference values loaded from disk', () => {
    const dir = makeTempDir();
    fs.writeFileSync(
      path.join(dir, 'users.json'),
      JSON.stringify({
        'user-1': {
          chatPopupModes: { fullscreen: 'nope', cinema: false, normal: 1, maxMessages: 99 },
          chatSound: 'off',
          chatSoundVolume: -50,
          lastSyncplayRoom: '   ',
        },
      })
    );
    const store = new UserProfileStore(dir, { syncplayServer: 's:1' });
    const prefs = store.getPrefs('user-1');
    expect(prefs.chatPopupModes).toEqual({
      fullscreen: true,
      cinema: false,
      normal: false,
      maxMessages: 10,
    });
    expect(prefs.chatSound).toBe(true);
    expect(prefs.chatSoundVolume).toBe(0);
    expect(prefs.lastSyncplayRoom).toBeUndefined();
  });

  it('tracks hydrated avatarUrl in memory and clears it when removed or deleted', () => {
    const dir = makeTempDir();
    const store = new UserProfileStore(dir, { syncplayServer: 's:1' });
    const dashedId = '0F8FAD5B-D9CB-469F-A165-70867728950E';
    const compactId = dashedId.replace(/-/g, '').toLowerCase();

    expect(store.getAvatarUrl(dashedId)).toBeUndefined();

    store.hydrate({ Id: dashedId, Name: 'Mika', Policy: {} });
    expect(store.getAvatarUrl(compactId)).toBeUndefined();

    store.hydrate({ Id: dashedId, Name: 'Mika', PrimaryImageTag: 'tag123', Policy: {} });
    expect(store.getAvatarUrl(compactId)).toBe(
      `/api/users/avatar/${encodeURIComponent(dashedId)}?tag=tag123`
    );

    store.hydrate({ Id: dashedId, Name: 'Mika', Policy: {} });
    expect(store.getAvatarUrl(compactId)).toBeUndefined();

    store.hydrate({ Id: dashedId, Name: 'Mika', PrimaryImageTag: 'tag456', Policy: {} });
    store.deletePrefs(compactId);
    expect(store.getAvatarUrl(dashedId)).toBeUndefined();
  });
});
