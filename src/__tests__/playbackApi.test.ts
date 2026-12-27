import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  pickPreferredAudioIndex,
  pickPreferredSubtitleIndex,
  playbackApi,
  type PlaybackAudioTrack,
  type PlaybackInfo,
  type PlaybackSubtitleTrack,
} from '../api/playbackApi';
import {
  buildHlsUrlWithAudio,
  canDirectPlayInBrowser,
  resolvePlayableJellyfinId,
} from '../utils/playbackHelpers';
import { MediaItem } from '../types';

describe('playbackApi helpers', () => {
  it('updates audioStreamIndex in HLS base URL without duplicating params', () => {
    const url = buildHlsUrlWithAudio(
      '/api/playback/proxy/hls/abc/master.m3u8?mediaSourceId=m1&audioStreamIndex=1',
      2
    );
    expect(url).toContain('mediaSourceId=m1');
    expect(url).toContain('audioStreamIndex=2');
  });

  it('picks the original language, and the usual track when it is not known or missing', () => {
    const tracks: PlaybackAudioTrack[] = [
      { index: 1, language: 'eng', label: 'English 5.1', isDefault: true },
      { index: 2, language: 'jpn', label: 'Japanese Commentary', isDefault: false, isExtra: true },
      { index: 3, language: 'jpn', label: 'Japanese 2.0', isDefault: false },
      { index: 4, language: 'ger', label: 'German 2.0', isDefault: false },
    ];
    expect(pickPreferredAudioIndex(tracks, 'ja')).toBe(3);
    expect(pickPreferredAudioIndex(tracks, 'de')).toBe(4);
    expect(pickPreferredAudioIndex(tracks, 'fr')).toBe(1);
    expect(pickPreferredAudioIndex(tracks)).toBe(1);
    expect(pickPreferredAudioIndex([], 'ja')).toBeUndefined();
  });

  it('picks the first visible server-ranked subtitle track when always-en is preferred', () => {
    const subs: PlaybackSubtitleTrack[] = [
      {
        index: 4,
        language: 'eng',
        codec: 'ass',
        label: 'English Dialogue (REVO)',
        isDefault: false,
        hidden: true,
        isSignsOrForced: false,
        vttUrl: '/vtt/4',
      },
      {
        index: 5,
        language: 'eng',
        codec: 'subrip',
        label: 'English SRT',
        isDefault: false,
        isSignsOrForced: false,
        vttUrl: '/vtt/5',
      },
      {
        index: 3,
        language: 'eng',
        codec: 'ass',
        label: 'English Signs & Songs (REVO)',
        isDefault: true,
        isSignsOrForced: true,
        vttUrl: '/vtt/3',
      },
    ];
    expect(pickPreferredSubtitleIndex(subs, 'on', ['en', 'eng'])).toBe(5);
    expect(pickPreferredSubtitleIndex(subs, 'off', ['en', 'eng'])).toBeNull();
    // Only signs, or only another language, is not what was asked for
    expect(pickPreferredSubtitleIndex([subs[2]], 'on', ['en'])).toBeNull();
    expect(pickPreferredSubtitleIndex(subs, 'on', ['fr', 'fre'])).toBeNull();
    expect(pickPreferredSubtitleIndex([{ ...subs[1], language: 'und' }], 'on', ['fr'])).toBe(5);
  });

  it('decides Direct Play accurately based on container, video bit depth, and audio codec', () => {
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
      qualities: [],
      audioTracks: [
        { index: 1, language: 'jpn', codec: 'opus', label: 'JP Opus', isDefault: true },
        { index: 2, language: 'eng', codec: 'aac', label: 'EN AAC', isDefault: false },
      ],
      subtitleTracks: [],
      intro: null,
      outro: null,
      trickplay: null,
    };

    expect(canDirectPlayInBrowser(base, 1, true, true)).toBe(true);
    // Safari/Firefox without MKV support must remux instead of Direct Play
    expect(canDirectPlayInBrowser(base, 1, true, false)).toBe(false);
    // MP4 and WebM Direct Play even when MKV is unsupported
    expect(canDirectPlayInBrowser({ ...base, container: 'mov,mp4,m4a' }, 1, true, false)).toBe(true);
    expect(canDirectPlayInBrowser({ ...base, container: 'webm' }, 1, true, false)).toBe(true);
    // Unsupported container remuxes via HLS
    expect(canDirectPlayInBrowser({ ...base, container: 'avi' }, 1, true, true)).toBe(false);
    expect(canDirectPlayInBrowser(base, 1, false, true)).toBe(false);
    // Secondary audio track requires HLS remux in HTML5 video
    expect(canDirectPlayInBrowser(base, 2, true, true)).toBe(false);
    // Hi10P (10-bit H.264) cannot Direct Play in Chrome
    expect(
      canDirectPlayInBrowser({ ...base, videoCodec: 'h264', videoBitDepth: 10 }, 1, true, true)
    ).toBe(false);
    // AC3 audio requires remux
    expect(
      canDirectPlayInBrowser(
        {
          ...base,
          audioTracks: [{ index: 1, language: 'eng', codec: 'ac3', label: 'EN AC3', isDefault: true }],
        },
        1,
        true,
        true
      )
    ).toBe(false);
  });

  it('returns null from resolvePlayableJellyfinId when an explicitly requested episode is missing', () => {
    const show = {
      id: 'show-1',
      episodes: [
        { number: 1, season: 1, title: 'Ep 1', downloaded: true, jellyfinEpisodeId: 'jf-ep1' },
        { number: 2, season: 1, title: 'Ep 2', downloaded: false },
      ],
    } as MediaItem;

    expect(resolvePlayableJellyfinId(show, 1, 1)).toBe('jf-ep1');
    expect(resolvePlayableJellyfinId(show, 2, 1)).toBeNull();
    expect(resolvePlayableJellyfinId(show, 99, 1)).toBeNull();
    expect(resolvePlayableJellyfinId(show, 1, 2)).toBeNull();
    // Without an explicit positive episode number (including initial 0), pick the first downloaded episode
    expect(resolvePlayableJellyfinId(show)).toBe('jf-ep1');
    expect(resolvePlayableJellyfinId(show, 0, 1)).toBe('jf-ep1');
  });

  describe('getNativeSource', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('passes mediaSourceId as a query param when provided', async () => {
      const fetchMock = vi.fn().mockImplementation(() =>
        Promise.resolve(
          new Response(JSON.stringify({ streamPath: '/api/playback/native-stream/t1' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        )
      );
      vi.stubGlobal('fetch', fetchMock);

      await playbackApi.getNativeSource('item/1', 'src 2');
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/playback/item%2F1/native-source?mediaSourceId=src%202',
        expect.anything()
      );

      fetchMock.mockClear();
      await playbackApi.getNativeSource('item-1');
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/playback/item-1/native-source',
        expect.anything()
      );
    });
  });
});
