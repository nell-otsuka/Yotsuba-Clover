import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BazarrClient, SubtitleFile } from '../services/bazarrClient.js';
import { JellyfinClient } from '../services/jellyfinClient.js';
import { ServiceKeyLoader } from '../services/serviceKeyLoader.js';
import { fitSubtitle } from '../services/subtitles/subtitleFit.js';
import { SubtitleGuard } from '../services/subtitles/subtitleGuard.js';
import { SubtitleFitStore } from '../store/subtitleFitStore.js';

vi.mock('../services/subtitles/subtitleFit.js', () => ({ fitSubtitle: vi.fn() }));

const KEY = 'ext:harbour film.en.srt';
const file = (size = 100): SubtitleFile => ({
  source: 'radarr',
  arrId: 4,
  videoId: 4,
  code2: 'en',
  hi: false,
  forced: false,
  path: '/media/Harbour Film.en.srt',
  size,
});

describe('SubtitleGuard', () => {
  let dir: string;
  let files: SubtitleFile[];
  let fits: SubtitleFitStore;
  const judge = vi.mocked(fitSubtitle);
  const bazarr = {
    listSubtitleFiles: vi.fn(async () => files),
    retimeSubtitle: vi.fn(async () => {
      files = [file(101)];
    }),
    rejectSubtitle: vi.fn(async () => {
      files = [file(files[0].size + 1)];
      return true;
    }),
  };
  const item = {
    Id: 'film',
    RunTimeTicks: 0,
    MediaSources: [
      {
        Id: 'film',
        Path: '/media/Harbour Film.mkv',
        MediaStreams: [
          { Type: 'Subtitle', Index: 2, IsExternal: true, Path: '/media/Harbour Film.en.srt' },
        ],
      },
    ],
  };
  const jellyfin = {
    getAllVideos: vi.fn(async () => [item]),
    getVideo: vi.fn(async () => item),
    refreshItem: vi.fn(async () => undefined),
    getSubtitleText: vi.fn(async () => 'WEBVTT'),
    openSpeechAudio: vi.fn(async () =>
      (async function* () {
        yield Buffer.concat([Buffer.from('data....'), Buffer.alloc(3200)]);
      })()
    ),
  };
  const createGuard = () =>
    new SubtitleGuard({
      bazarr: bazarr as unknown as BazarrClient,
      jellyfin: jellyfin as unknown as JellyfinClient,
      keyLoader: { getKeys: () => ({ jellyfin: 'x' }) } as unknown as ServiceKeyLoader,
      fits,
      pollMs: 1,
    });

  beforeEach(() => {
    vi.clearAllMocks();
    judge.mockReset();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-'));
    fits = new SubtitleFitStore(dir);
    files = [file()];
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('corrects the timing once and does not check the same file again', async () => {
    const timing = { fromFps: 23.976, toFps: 25, shiftSec: 28.2 };
    judge
      .mockReturnValueOnce({ status: 'fixable', timing })
      .mockReturnValueOnce({ status: 'fits' });
    const guard = createGuard();
    await guard.sweep();
    await guard.sweep();
    expect(bazarr.retimeSubtitle).toHaveBeenCalledExactlyOnceWith(file(), timing);
    expect(new SubtitleFitStore(dir).get('film', KEY)).toMatchObject({
      status: 'fixed',
      size: 101,
    });
    expect(jellyfin.openSpeechAudio).toHaveBeenCalledOnce();
  });

  it('replaces a wrong file until one fits', async () => {
    judge
      .mockReturnValueOnce({ status: 'wrong' })
      .mockReturnValueOnce({ status: 'wrong' })
      .mockReturnValueOnce({ status: 'fits' });
    await createGuard().sweep();
    expect(bazarr.rejectSubtitle).toHaveBeenCalledTimes(2);
    expect(fits.get('film', KEY)?.status).toBe('fits');
  });

  it('stops replacing after a few tries', async () => {
    judge.mockReturnValue({ status: 'wrong' });
    await createGuard().sweep();
    expect(bazarr.rejectSubtitle).toHaveBeenCalledTimes(3);
    expect(fits.get('film', KEY)?.status).toBe('wrong');
  });

  it('tries again after a service changed, although it had given up', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const readAudio = jellyfin.openSpeechAudio.getMockImplementation()!;
    jellyfin.openSpeechAudio.mockRejectedValue(new Error('No audio'));
    judge.mockReturnValue({ status: 'fits' });
    const guard = createGuard();
    for (let i = 0; i < 10; i++) await guard.sweep();
    jellyfin.openSpeechAudio.mockImplementation(readAudio);
    await guard.sweep();
    expect(fits.get('film', KEY)).toBeUndefined();
    guard.forget();
    await guard.sweep();
    expect(fits.get('film', KEY)?.status).toBe('fits');
  });

  it('waits for a key that is still being looked up', async () => {
    judge.mockReturnValue({ status: 'fits' });
    await new SubtitleGuard({
      bazarr: bazarr as unknown as BazarrClient,
      jellyfin: jellyfin as unknown as JellyfinClient,
      keyLoader: {
        getKeys: () => ({ jellyfin: '' }),
        ensureKeys: async () => ({ jellyfin: 'late' }),
      } as unknown as ServiceKeyLoader,
      fits,
      pollMs: 1,
    }).sweep();
    expect(jellyfin.getAllVideos).toHaveBeenCalledWith('late');
    expect(jellyfin.openSpeechAudio.mock.calls[0]).toContain('late');
  });

  it('never deletes anything when the audio cannot be read', async () => {
    jellyfin.openSpeechAudio.mockRejectedValueOnce(new Error('No audio'));
    await createGuard().sweep();
    expect(bazarr.rejectSubtitle).not.toHaveBeenCalled();
    expect(fits.get('film', KEY)).toBeUndefined();
  });
});
