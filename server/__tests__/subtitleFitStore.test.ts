import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SubtitleFitStore } from '../store/subtitleFitStore.js';

const entry = { status: 'wrong' as const, language: 'en', path: '/media/a.en.srt', size: 5 };

describe('SubtitleFitStore', () => {
  let dir: string;
  let fits: SubtitleFitStore;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-fits-'));
    fits = new SubtitleFitStore(dir);
    fits.set('film', 'ext:a', entry);
    fits.set('film', 'ext:b', entry);
    fits.set('other', 'ext:a', entry);
    fits.reject('film', 'site:x');
    fits.reject('other', 'site:x');
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('forgets videos that are gone, also what was refused for them', () => {
    fits.removeItems(['film', 'unknown']);
    for (const store of [fits, new SubtitleFitStore(dir)]) {
      expect(store.get('film', 'ext:a')).toBeUndefined();
      expect(store.isRejected('film', 'site:x')).toBe(false);
      expect(store.get('other', 'ext:a')).toEqual(entry);
      expect(store.isRejected('other', 'site:x')).toBe(true);
    }
  });

  it('forgets one subtitle file, but not what was refused for the video', () => {
    fits.remove('film', 'ext:a');
    for (const store of [fits, new SubtitleFitStore(dir)]) {
      expect(store.get('film', 'ext:a')).toBeUndefined();
      expect(store.get('film', 'ext:b')).toEqual(entry);
      expect(store.isRejected('film', 'site:x')).toBe(true);
    }
  });
});
