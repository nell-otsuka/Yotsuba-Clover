import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  readJsonFile,
  removeLeftovers,
  UserJsonStore,
  writeFileAtomic,
  writeJsonFile,
} from '../store/jsonFile.js';
import { DownloadStore } from '../store/downloadStore.js';

const tempDirs: string[] = [];

function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-jsonfile-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('jsonFile', () => {
  it('writes timestamped damaged backups without overwriting prior backups', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const dir = makeTempDir();
    const file = path.join(dir, 'data.json');
    const nowSpy = vi.spyOn(Date, 'now');

    nowSpy.mockReturnValue(1000);
    fs.writeFileSync(file, '{broken-1');
    expect(readJsonFile(file)).toBeNull();

    nowSpy.mockReturnValue(2000);
    fs.writeFileSync(file, '{broken-2');
    expect(readJsonFile(file)).toBeNull();

    expect(fs.readFileSync(`${file}.1000.damaged`, 'utf8')).toBe('{broken-1');
    expect(fs.readFileSync(`${file}.2000.damaged`, 'utf8')).toBe('{broken-2');
  });

  it('retries renameSync briefly on EPERM/EBUSY and cleans up temp file', () => {
    const dir = makeTempDir();
    const file = path.join(dir, 'items.json');
    const origRename = fs.renameSync;
    let calls = 0;

    vi.spyOn(fs, 'renameSync').mockImplementation((src, dest) => {
      calls++;
      if (calls === 1) {
        const err = Object.assign(new Error('busy'), { code: 'EBUSY' });
        throw err;
      }
      if (calls === 2) {
        const err = Object.assign(new Error('perm'), { code: 'EPERM' });
        throw err;
      }
      return origRename(src, dest);
    });

    writeJsonFile(file, { ok: true });
    expect(calls).toBe(3);
    expect(readJsonFile(file)).toEqual({ ok: true });
    expect(fs.readdirSync(dir)).toEqual(['items.json']);
  });

  it('falls back to writing directly with mode 0o600 and removes the temp file when rename keeps failing', () => {
    const dir = makeTempDir();
    const file = path.join(dir, 'secret.json');
    vi.spyOn(fs, 'renameSync').mockImplementation(() => {
      throw Object.assign(new Error('locked'), { code: 'EPERM' });
    });
    const writeSpy = vi.spyOn(fs, 'writeFileSync');

    writeJsonFile(file, { token: 'abc' });
    expect(readJsonFile(file)).toEqual({ token: 'abc' });
    expect(fs.readdirSync(dir)).toEqual(['secret.json']);
    const fallbackCall = writeSpy.mock.calls.find(([target]) => target === file);
    expect(fallbackCall?.[2]).toMatchObject({ mode: 0o600 });
  });

  it('writes binary buffers via writeFileAtomic with retry and fallback', () => {
    const dir = makeTempDir();
    const file = path.join(dir, 'poster.png');
    const bytes = Buffer.from('89504e470d0a1a0a', 'hex');
    vi.spyOn(fs, 'renameSync').mockImplementation(() => {
      throw Object.assign(new Error('busy'), { code: 'EBUSY' });
    });

    writeFileAtomic(file, bytes);
    expect(fs.readFileSync(file).equals(bytes)).toBe(true);
    expect(fs.readdirSync(dir)).toEqual(['poster.png']);
  });
});

describe('UserJsonStore', () => {
  it('does not show something that could not be saved', () => {
    const dir = makeTempDir();
    const store = new UserJsonStore<string[]>(dir, 'anilist', (raw) => (raw as string[]) ?? []);
    store.write('mika', ['old']);
    const failing = vi.spyOn(fs, 'writeFileSync').mockImplementation(() => {
      throw new Error('disk full');
    });
    expect(() => store.write('mika', ['new'])).toThrow('disk full');
    failing.mockRestore();
    expect(store.read('mika')).toEqual(['old']);
  });
});

describe('DownloadStore', () => {
  it('ignores malformed records and temporarySeries entries on load', () => {
    const dir = makeTempDir();
    fs.writeFileSync(
      path.join(dir, 'downloads.json'),
      JSON.stringify({
        records: [
          null,
          'bad',
          { id: '' },
          { id: 'valid-1', step: 'downloading' },
        ],
        temporarySeries: [
          'bad',
          [10],
          ['10', 123],
          [42, 999],
        ],
      })
    );

    const store = new DownloadStore(dir);
    expect([...store.records.keys()]).toEqual(['valid-1']);
    expect([...store.temporarySeries.entries()]).toEqual([[42, 999]]);
  });
});

describe('removeLeftovers', () => {
  it('deletes only the temporary files a crash left', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-left-'));
    const names = ['users.json', 'users.json.812.0a1b2c3d.tmp', 'mine.tmp'];
    names.forEach((name) => fs.writeFileSync(path.join(dir, name), '{}'));
    removeLeftovers(dir);
    expect(fs.readdirSync(dir).sort()).toEqual(['mine.tmp', 'users.json']);
    fs.rmSync(dir, { recursive: true });
  });

  it('also looks into the folders of the app, and into no other folder', () => {
    const dir = makeTempDir();
    const left = 'mika.json.812.0a1b2c3d.tmp';
    for (const folder of ['anilist', 'artwork', 'rewatches', 'backup']) {
      fs.mkdirSync(path.join(dir, folder));
      fs.writeFileSync(path.join(dir, folder, left), '{}');
      fs.writeFileSync(path.join(dir, folder, 'mika.json'), '{}');
    }
    removeLeftovers(dir);
    for (const folder of ['anilist', 'artwork', 'rewatches']) {
      expect(fs.readdirSync(path.join(dir, folder))).toEqual(['mika.json']);
    }
    expect(fs.readdirSync(path.join(dir, 'backup'))).toContain(left);
  });
});
