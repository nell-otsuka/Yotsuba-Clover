import { describe, expect, it } from 'vitest';
import {
  applyVideoQuality,
  readSourceVideo,
  takeSourceVideo,
  videoQualities,
  writeSourceVideo,
} from '../services/videoQuality.js';

const list = (Width: number, Height: number, BitRate?: number) =>
  videoQualities(readSourceVideo({ Type: 'Video', Index: 0, Width, Height, BitRate }));
const ids = (...video: Parameters<typeof list>) => list(...video).map((q) => q.id);

describe('videoQualities', () => {
  it('only offers what is smaller than the video', () => {
    expect(ids(1920, 1080, 6_000_000)).toEqual(['original', '720p', '480p', '360p']);
    expect(ids(3840, 2160, 40_000_000)).toEqual(['original', '1080p', '720p', '480p', '360p']);
    expect(ids(640, 360, 500_000)).toEqual(['original']);
  });

  it('always lists every smaller size, with a rate that follows the original', () => {
    const rates = (bitrate?: number) => list(1920, 1080, bitrate).map((q) => q.detail);
    expect(rates(6_000_000)).toEqual(['6 Mbps', '4 Mbps', '1.5 Mbps', '0.7 Mbps']);
    expect(rates(3_000_000)).toEqual(['3 Mbps', '2 Mbps', '1.3 Mbps', '0.7 Mbps']);
    // 720p gets a bit more than its share, or Jellyfin would shrink it
    expect(rates(1_400_000)).toEqual(['1.4 Mbps', '1.2 Mbps', '0.6 Mbps', '0.5 Mbps']);
    expect(rates(800_000)).toEqual(['0.8 Mbps', '0.8 Mbps', '0.4 Mbps', '0.3 Mbps']);
    expect(rates()).toEqual([undefined, '4 Mbps', '1.5 Mbps', '0.7 Mbps']);
  });

  it('counts a wide movie by its width', () => {
    expect(ids(1920, 800, 6_000_000)).toEqual(['original', '720p', '480p', '360p']);
  });

  it('offers the same size again when the file is much heavier', () => {
    expect(ids(1920, 1080, 25_000_000)).toContain('1080p');
  });

  it('says what the original is', () => {
    const original = (Width: number, Height: number, BitRate?: number) => {
      const [first] = list(Width, Height, BitRate);
      return [first.label, first.detail];
    };
    expect(original(1440, 1080, 8_240_000)).toEqual(['1080p Original', '8.2 Mbps']);
    expect(original(1920, 800, 14_600_000)).toEqual(['1080p Original', '15 Mbps']);
    expect(original(3840, 1600)).toEqual(['4K Original', undefined]);
    expect(videoQualities(readSourceVideo(undefined))[0].label).toBe('Original');
  });

  it('offers Original alone when the size is unknown', () => {
    expect(videoQualities(readSourceVideo(undefined)).map((q) => q.id)).toEqual(['original']);
  });
});

describe('applyVideoQuality', () => {
  const params = (quality: string | null, bitrate = 6_000_000) => {
    const p = new URLSearchParams();
    writeSourceVideo(p, { height: 1080, bitrate });
    applyVideoQuality(p, quality, takeSourceVideo(p));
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

  it('asks for the rate that the list shows', () => {
    expect(params('480p', 1_500_000).VideoBitrate).toBe('666667');
    expect(params('720p', 1_400_000).VideoBitrate).toBe('1203333');
    const old = new URLSearchParams();
    applyVideoQuality(old, '480p', takeSourceVideo(old));
    expect(old.get('VideoBitrate')).toBe('1500000');
  });
});
