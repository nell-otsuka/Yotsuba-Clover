import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BazarrClient, SubtitleFile } from '../services/bazarrClient.js';
import { ArrTitles } from '../services/downloads/arrTitles.js';
import { JellyfinClient } from '../services/jellyfinClient.js';
import { SubtitleGuard } from '../services/subtitles/subtitleGuard.js';
import {
  deleteExternalSubtitle,
  downloadManualSubtitle,
} from '../services/subtitles/subtitlesOperations.js';
import { candidateKey } from '../services/subtitles/subtitleTracks.js';
import { SubtitleFitStore } from '../store/subtitleFitStore.js';
import { SubtitleVisibilityStore } from '../store/subtitleVisibilityStore.js';

const FILE = '/media/Harbour Film.en.srt';
const KEY = 'ext:harbour film.en.srt';
const session = { userId: 'u1', jellyfinToken: 'tok' };
const file: SubtitleFile = {
  source: 'radarr',
  arrId: 4,
  videoId: 4,
  code2: 'en',
  hi: false,
  forced: false,
  path: FILE,
  size: 100,
};
const input = {
  tmdbId: 9,
  format: 'movie' as const,
  jellyfinItemId: 'film',
  provider: 'site',
  subtitle: 'abc',
  releaseInfo: 'Harbour.Film.2020',
  hi: false,
  forced: false,
};

describe('a downloaded subtitle that is for another film', () => {
  let dir: string;
  let fits: SubtitleFitStore;
  let hasFile: boolean;
  const restoreSubtitleFile = vi.fn(async () => {});
  const deleteSubtitleFile = vi.fn(async () => {});

  beforeEach(() => {
    vi.clearAllMocks();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-subops-'));
    fits = new SubtitleFitStore(dir);
    hasFile = false;
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const createDeps = () => ({
    bazarr: {
      downloadManualSubtitle: async () => {
        hasFile = true;
      },
      findNewestDownload: async () => file,
      restoreSubtitleFile,
      deleteSubtitleFile,
      deleteExternalSubtitle: async () => {
        hasFile = false;
      },
    } as unknown as BazarrClient,
    titles: { findExisting: async () => ({ id: 4 }) } as unknown as ArrTitles,
    jellyfin: {
      getItem: async () => ({
        Id: 'film',
        MediaSources: [
          {
            Id: 'src',
            MediaStreams: hasFile
              ? [{ Type: 'Subtitle', Index: 2, IsExternal: true, Path: FILE }]
              : [],
          },
        ],
      }),
      getSubtitleText: async () => 'the old text',
      refreshItem: async () => {},
    } as unknown as JellyfinClient,
    subtitleVisibility: new SubtitleVisibilityStore(dir),
    subtitleFits: fits,
    subtitleGuard: {
      checkFile: async () => {
        fits.set('film', KEY, { status: 'wrong', language: 'en', path: FILE, size: 100 });
        return 'wrong';
      },
    } as unknown as SubtitleGuard,
    pollIntervalMs: 1,
    downloadWaitMs: 20,
    deleteWaitMs: 20,
  });

  it('is replaced by the one from before', async () => {
    hasFile = true;
    await expect(downloadManualSubtitle(createDeps(), session, input)).rejects.toMatchObject({
      status: 422,
      message: expect.stringContaining('Your previous one was kept'),
    });
    expect(restoreSubtitleFile).toHaveBeenCalledExactlyOnceWith(file, 'the old text');
    expect(deleteSubtitleFile).not.toHaveBeenCalled();
    // The one that is back must not be marked as wrong
    expect(fits.get('film', KEY)).toBeUndefined();
    expect(fits.isRejected('film', candidateKey('site', 'Harbour.Film.2020'))).toBe(true);
  });

  it('is deleted when there was none before', async () => {
    await expect(downloadManualSubtitle(createDeps(), session, input)).rejects.toMatchObject({
      status: 422,
      message: expect.stringContaining('it was removed'),
    });
    expect(deleteSubtitleFile).toHaveBeenCalledExactlyOnceWith(file);
    expect(restoreSubtitleFile).not.toHaveBeenCalled();
    expect(fits.get('film', KEY)).toBeUndefined();
  });

  it('is forgotten when an admin deletes it', async () => {
    hasFile = true;
    fits.set('film', KEY, { status: 'wrong', language: 'en', path: FILE, size: 100 });
    await deleteExternalSubtitle(createDeps(), session, { ...input, language: 'en', path: FILE });
    expect(fits.get('film', KEY)).toBeUndefined();
  });
});
