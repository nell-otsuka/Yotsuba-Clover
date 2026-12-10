import { describe, expect, it } from 'vitest';
import {
  buildHlsUrlWithAudio,
  canDirectPlayInBrowser,
  pickPreferredAudioIndex,
  pickPreferredSubtitleIndex,
  PlaybackAudioTrack,
  PlaybackInfo,
  PlaybackSubtitleTrack,
} from '../api/playbackApi';

describe('playbackApi helpers', () => {
  it('updates audioStreamIndex in HLS base URL without duplicating params', () => {
    const url = buildHlsUrlWithAudio(
      '/api/playback/proxy/hls/abc/master.m3u8?mediaSourceId=m1&audioStreamIndex=1',
      2
    );
    expect(url).toContain('mediaSourceId=m1');
    expect(url).toContain('audioStreamIndex=2');
  });

  it('selects Japanese audio for anime when original audio is preferred', () => {
    const tracks: PlaybackAudioTrack[] = [
      { index: 1, language: 'eng', label: 'English 5.1', isDefault: true },
      { index: 2, language: 'jpn', label: 'Japanese 2.0', isDefault: false },
    ];
    expect(pickPreferredAudioIndex(tracks, 'original', true)).toBe(2);
    expect(pickPreferredAudioIndex(tracks, 'english', true)).toBe(1);
  });

  it('skips Signs & Songs and picks full English dialogue when always-en is preferred', () => {
    const subs: PlaybackSubtitleTrack[] = [
      {
        index: 3,
        language: 'eng',
        codec: 'ass',
        label: 'English · Signs & Songs (REVO)',
        isDefault: true,
        isSignsOrForced: true,
        vttUrl: '/vtt/3',
        assUrl: '/ass/3',
      },
      {
        index: 4,
        language: 'eng',
        codec: 'ass',
        label: 'English · Dialogue (REVO)',
        isDefault: false,
        isSignsOrForced: false,
        vttUrl: '/vtt/4',
        assUrl: '/ass/4',
      },
      {
        index: 5,
        language: 'eng',
        codec: 'subrip',
        label: 'English · SRT',
        isDefault: false,
        isSignsOrForced: false,
        vttUrl: '/vtt/5',
        assUrl: '/ass/5',
      },
    ];
    expect(pickPreferredSubtitleIndex(subs, 'always-en')).toBe(4);
    expect(pickPreferredSubtitleIndex(subs, 'forced')).toBe(3);
    expect(pickPreferredSubtitleIndex(subs, 'off')).toBeNull();
  });

  it('decides Direct Play accurately based on video bit depth and audio codec', () => {
    const base: PlaybackInfo = {
      itemId: '1',
      mediaSourceId: '1',
      title: 'Test',
      videoCodec: 'hevc',
      videoBitDepth: 10,
      container: 'mkv',
      durationSec: 1400,
      resumeSec: 0,
      directUrl: '/direct',
      hlsBaseUrl: '/hls',
      audioTracks: [
        { index: 1, language: 'jpn', codec: 'opus', label: 'JP Opus', isDefault: true },
        { index: 2, language: 'eng', codec: 'aac', label: 'EN AAC', isDefault: false },
      ],
      subtitleTracks: [],
      intro: null,
    };

    expect(canDirectPlayInBrowser(base, 1, true)).toBe(true);
    expect(canDirectPlayInBrowser(base, 1, false)).toBe(false);
    // Secondary audio track requires HLS remux in HTML5 video
    expect(canDirectPlayInBrowser(base, 2, true)).toBe(false);
    // Hi10P (10-bit H.264) cannot Direct Play in Chrome
    expect(canDirectPlayInBrowser({ ...base, videoCodec: 'h264', videoBitDepth: 10 }, 1, true)).toBe(
      false
    );
    // AC3 audio requires remux
    expect(
      canDirectPlayInBrowser(
        {
          ...base,
          audioTracks: [{ index: 1, language: 'eng', codec: 'ac3', label: 'EN AC3', isDefault: true }],
        },
        1,
        true
      )
    ).toBe(false);
  });
});
