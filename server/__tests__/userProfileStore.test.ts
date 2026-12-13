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
    const store = new UserProfileStore(dir, { syncplayServer: 's:1', syncplayRoom: 'r' });

    expect(store.getPrefs('user-1').autoSkipSegments).toBe(false);
    expect('autoSkipIntro' in store.getPrefs('user-1')).toBe(false);
    expect(store.getPrefs('user-2').autoSkipSegments).toBe(true);
  });

  it('keeps subtitle settings and falls back from bad saved values', () => {
    const dir = makeTempDir();
    const store = new UserProfileStore(dir, { syncplayServer: 's:1', syncplayRoom: 'r' });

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
      syncplayRoom: 'Watch Party',
    });

    const prefs = store.getPrefs('user-1');
    expect(prefs.accent).toBe('crimson');
    expect(prefs.detailBackdrop).toBe(false);
    expect(prefs.syncplayEnabled).toBe(false);
    expect('defaultTab' in prefs).toBe(false);

    const hydrated = store.hydrate({
      Id: 'user-1',
      Name: 'Nelly',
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
    expect(persisted['user-1'].accent).toBe('ice');
    expect('defaultTab' in persisted['user-1']).toBe(false);
  });
});
