import { describe, expect, it } from 'vitest';
import { applyVideoQuality, videoQualities } from '../services/videoQuality.js';

const ids = (Width: number, Height: number, BitRate?: number) =>
  videoQualities({ Type: 'Video', Index: 0, Width, Height, BitRate }).map((q) => q.id);

describe('videoQualities', () => {
  it('only offers what is smaller than the video', () => {
    expect(ids(1920, 1080, 6_000_000)).toEqual(['original', '720p', '480p', '360p']);
    expect(ids(3840, 2160, 40_000_000)).toEqual(['original', '1080p', '720p', '480p', '360p']);
    expect(ids(640, 360, 500_000)).toEqual(['original']);
  });

  it('leaves out what would not save data on a small file', () => {
    expect(ids(1920, 1080, 1_500_000)).toEqual(['original', '360p']);
    expect(ids(1920, 1080, 3_000_000)).toEqual(['original', '480p', '360p']);
    expect(ids(1920, 1080)).toEqual(['original', '720p', '480p', '360p']);
  });

  it('counts a wide movie by its width', () => {
    expect(ids(1920, 800, 6_000_000)).toEqual(['original', '720p', '480p', '360p']);
  });

  it('offers the same size again when the file is much heavier', () => {
    expect(ids(1920, 1080, 25_000_000)).toContain('1080p');
  });

  it('says what the original is', () => {
    const original = (Width: number, Height: number, BitRate?: number) => {
      const [first] = videoQualities({ Type: 'Video', Index: 0, Width, Height, BitRate });
      return [first.label, first.detail];
    };
    expect(original(1440, 1080, 8_240_000)).toEqual(['1080p Original', '8.2 Mbps']);
    expect(original(1920, 800, 14_600_000)).toEqual(['1080p Original', '15 Mbps']);
    expect(original(3840, 1600)).toEqual(['4K Original', undefined]);
    expect(videoQualities(undefined)[0].label).toBe('Original');
  });

  it('offers Original alone when the size is unknown', () => {
    expect(videoQualities(undefined).map((q) => q.id)).toEqual(['original']);
  });
});

describe('applyVideoQuality', () => {
  const params = (quality: string | null) => {
    const p = new URLSearchParams();
    applyVideoQuality(p, quality);
    return Object.fromEntries(p);
  };

  it('always names a bitrate, also for an unknown quality', () => {
    const original = { VideoBitrate: '120000000', AllowVideoStreamCopy: 'true' };
    expect(params('original')).toEqual(original);
    expect(params(null)).toEqual(original);
    expect(params('9999p')).toEqual(original);
  });

  it('limits size and data for a smaller version', () => {
    expect(params('720p')).toEqual({
      VideoBitrate: '4000000',
      AllowVideoStreamCopy: 'false',
      MaxWidth: '1280',
      MaxHeight: '720',
    });
  });
});
