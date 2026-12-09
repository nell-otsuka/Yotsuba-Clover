import { describe, expect, it } from 'vitest';
import {
  buildHlsUrlWithAudio,
  pickPreferredAudioIndex,
  pickPreferredSubtitleIndex,
  PlaybackAudioTrack,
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

  it('selects English ASS subtitles over SRT when always-en is preferred', () => {
    const subs: PlaybackSubtitleTrack[] = [
      {
        index: 3,
        language: 'eng',
        codec: 'subrip',
        label: 'English SRT',
        isDefault: false,
        vttUrl: '/vtt/3',
        assUrl: '/ass/3',
      },
      {
        index: 4,
        language: 'eng',
        codec: 'ass',
        label: 'English ASS',
        isDefault: true,
        vttUrl: '/vtt/4',
        assUrl: '/ass/4',
      },
      {
        index: 5,
        language: 'eng',
        codec: 'ass',
        label: 'English Signs & Songs (Forced)',
        isDefault: false,
        vttUrl: '/vtt/5',
        assUrl: '/ass/5',
      },
    ];
    expect(pickPreferredSubtitleIndex(subs, 'always-en')).toBe(4);
    expect(pickPreferredSubtitleIndex(subs, 'forced')).toBe(5);
    expect(pickPreferredSubtitleIndex(subs, 'off')).toBeNull();
  });
});
