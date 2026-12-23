import { afterEach, describe, expect, it, vi } from 'vitest';
import { BazarrClient } from '../services/bazarrClient.js';
import { SubtitleFollower } from '../services/downloads/subtitleFollower.js';

describe('SubtitleFollower', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('throws on persistent Bazarr outages instead of returning false as missing subtitles', async () => {
    vi.useFakeTimers();
    const bazarr = {
      hasEnglishSubtitles: vi.fn(async () => {
        throw new Error('Bazarr does not answer');
      }),
      searchMissing: vi.fn(async () => {
        throw new Error('Bazarr does not answer');
      }),
    } as unknown as BazarrClient;

    const follower = new SubtitleFollower(bazarr);
    const controller = new AbortController();
    const promise = follower.follow('sonarr', 1, [101], controller.signal);
    const caught = promise.catch((err: unknown) => err);
    await vi.advanceTimersByTimeAsync(16 * 60_000);
    const err = await caught;
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toBe('Bazarr does not answer');
  });

  it('returns false when Bazarr answers that subtitles are still missing after searching', async () => {
    vi.useFakeTimers();
    const bazarr = {
      hasEnglishSubtitles: vi.fn(async () => false),
      searchMissing: vi.fn(async () => undefined),
    } as unknown as BazarrClient;

    const follower = new SubtitleFollower(bazarr);
    const controller = new AbortController();
    const promise = follower.follow('sonarr', 1, [101], controller.signal);
    await vi.advanceTimersByTimeAsync(16 * 60_000);
    expect(await promise).toBe(false);
  });
});
