import { createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PlaybackSubtitleTrack } from '../../../api/playbackApi';
import { useAniListSync } from '../../../hooks/useAniListSync';
import { AniListPanel } from '../AniListPanel';
import { PlayerControls } from '../PlayerControls';
import { VideoViewport } from '../VideoViewport';
import {
  computeWatchedPct,
  resolveInitialEpisode,
  resolveInitialSeason,
  resolveRefreshedSubtitleIndex,
  shouldAcceptMediaEvent,
  shouldFlushProgress,
  versionedSubtitleTrack,
} from '../../../utils/playbackHelpers';
import { pickDefaultSeason } from '../../../utils/seasons';

describe('WatchView episode-switch and subtitle refresh guards', () => {
  it('rejects stale events while switching episodes or when eventItemId mismatches', () => {
    expect(shouldAcceptMediaEvent('ep-2', 'ep-1', 'ep-1')).toBe(false);
    expect(shouldAcceptMediaEvent('ep-2', 'ep-1', 'ep-2')).toBe(false);
    expect(shouldAcceptMediaEvent('ep-2', 'ep-2', 'ep-1')).toBe(false);
    expect(shouldAcceptMediaEvent('ep-2', null, 'ep-2')).toBe(false);
    expect(shouldAcceptMediaEvent(null, 'ep-1', 'ep-1')).toBe(false);
    expect(shouldAcceptMediaEvent('ep-2', 'ep-2', 'ep-2')).toBe(true);
    expect(shouldAcceptMediaEvent('ep-2', 'ep-2')).toBe(true);
  });

  it('gates watchedPct on chosenInfo and actual playback progress', () => {
    expect(
      computeWatchedPct({
        hasChosenInfo: false,
        progressDirty: true,
        currentTime: 1300,
        durationSec: 1400,
      })
    ).toBe(0);
    expect(
      computeWatchedPct({
        hasChosenInfo: true,
        progressDirty: false,
        currentTime: 1300,
        durationSec: 1400,
      })
    ).toBe(0);
    expect(
      computeWatchedPct({
        hasChosenInfo: true,
        progressDirty: true,
        currentTime: 1260,
        durationSec: 1400,
      })
    ).toBe(90);
    expect(
      computeWatchedPct({
        hasChosenInfo: true,
        progressDirty: true,
        currentTime: 40,
        durationSec: 60,
      })
    ).toBe(0);
  });

  it('keeps the selected subtitle on refresh unless hidden or removed, and preserves Off', () => {
    const tracks: PlaybackSubtitleTrack[] = [
      {
        index: 2,
        language: 'eng',
        codec: 'ass',
        label: 'English',
        isDefault: true,
        vttUrl: '/sub/2.vtt',
      },
      {
        index: 3,
        language: 'eng',
        codec: 'srt',
        label: 'English Alt',
        isDefault: false,
        hidden: true,
        vttUrl: '/sub/3.vtt',
      },
    ];

    expect(resolveRefreshedSubtitleIndex(null, tracks, 2)).toBeNull();
    expect(resolveRefreshedSubtitleIndex(null, tracks, 2, undefined, true)).toBeNull();
    expect(resolveRefreshedSubtitleIndex(null, tracks, 2, undefined, false)).toBe(2);
    expect(resolveRefreshedSubtitleIndex(null, tracks, null, undefined, false)).toBeNull();
    expect(resolveRefreshedSubtitleIndex(2, tracks, 2)).toBe(2);
    expect(resolveRefreshedSubtitleIndex(3, tracks, 2)).toBe(2);
    expect(resolveRefreshedSubtitleIndex(9, tracks, 2)).toBe(2);
    expect(resolveRefreshedSubtitleIndex(3, tracks, null)).toBeNull();

    const shifted: PlaybackSubtitleTrack[] = [
      {
        index: 0,
        trackKey: 'ext:new.en.hi.srt',
        language: 'eng',
        codec: 'subrip',
        label: 'English HI',
        isDefault: false,
        vttUrl: '/sub/0.vtt?k=ext%3Anew.en.hi.srt',
      },
      {
        index: 1,
        trackKey: 'ext:old.en.srt',
        language: 'eng',
        codec: 'subrip',
        label: 'English',
        isDefault: false,
        vttUrl: '/sub/1.vtt?k=ext%3Aold.en.srt',
      },
    ];
    expect(resolveRefreshedSubtitleIndex(0, shifted, 0, 'ext:old.en.srt')).toBe(1);
    expect(resolveRefreshedSubtitleIndex(0, shifted, 0, 'ext:deleted.srt')).toBe(0);
    expect(resolveRefreshedSubtitleIndex(0, shifted, null, 'ext:deleted.srt')).toBeNull();
  });

  it('preserves Season 0 and Season 2+-only fallbacks with nullish coalescing', () => {
    expect(
      resolveInitialSeason({ initialSeason: 0, resumeSeason: 2, firstDownloadedSeason: 1 })
    ).toBe(0);
    expect(
      resolveInitialSeason({ initialSeason: undefined, resumeSeason: 0, firstDownloadedSeason: 1 })
    ).toBe(0);
    expect(
      resolveInitialSeason({
        initialSeason: undefined,
        resumeSeason: undefined,
        firstDownloadedSeason: 2,
      })
    ).toBe(2);
    expect(
      resolveInitialSeason({
        initialSeason: undefined,
        resumeSeason: undefined,
        firstDownloadedSeason: 0,
      })
    ).toBe(0);
    expect(resolveInitialSeason({})).toBe(1);
  });

  it('prefers regular seasons over Season 0 specials and resolves first downloaded episode', () => {
    const groups = [
      {
        seasonNum: 0,
        year: '2020',
        episodes: [
          {
            number: 1,
            season: 0,
            title: 'OVA',
            overview: '',
            durationMin: 24,
            airDate: '',
            still: '',
            downloaded: true,
            watched: false,
          },
        ],
        total: 1,
        downloadedCount: 1,
        allReady: true,
        partial: false,
      },
      {
        seasonNum: 1,
        year: '2020',
        episodes: [
          {
            number: 1,
            season: 1,
            title: 'Ep 1',
            overview: '',
            durationMin: 24,
            airDate: '',
            still: '',
            downloaded: false,
            watched: false,
          },
          {
            number: 2,
            season: 1,
            title: 'Ep 2',
            overview: '',
            durationMin: 24,
            airDate: '',
            still: '',
            downloaded: true,
            watched: false,
          },
        ],
        total: 2,
        downloadedCount: 1,
        allReady: false,
        partial: true,
      },
    ];
    expect(pickDefaultSeason(groups)).toBe(1);
    expect(resolveInitialEpisode(groups, 1, {})).toBe(2);
    const firstSeen = groups[1].episodes.map((ep) => ({
      ...ep,
      downloaded: true,
      watched: ep.number === 1,
    }));
    expect(resolveInitialEpisode([{ ...groups[1], episodes: firstSeen }], 1, {})).toBe(2);
    expect(resolveInitialEpisode(groups, 1, { resumeEpisode: 1 })).toBe(1);
    expect(resolveInitialEpisode([], 1, {})).toBe(0);
  });

  it('appends subtitlesVersion cache-buster to vttUrl for in-place external track overwrites', () => {
    const track: PlaybackSubtitleTrack = {
      index: 0,
      trackKey: 'ext:dune.en.srt',
      language: 'eng',
      codec: 'subrip',
      label: 'English',
      isDefault: false,
      vttUrl: '/api/playback/proxy/sub/d/d/0/Stream.vtt?k=ext%3Adune.en.srt',
    };
    expect(versionedSubtitleTrack(track, 0).vttUrl).toBe(track.vttUrl);
    expect(versionedSubtitleTrack(track, 3).vttUrl).toBe(`${track.vttUrl}&v=3`);
    expect(versionedSubtitleTrack({ ...track, vttUrl: '/sub.vtt' }, 2).vttUrl).toBe('/sub.vtt?v=2');
  });
});

describe('VideoViewport progress flush rules and transitions', () => {
  it('flushes <= 1s after playback started or explicit seek, and skips duplicates after stop', () => {
    expect(
      shouldFlushProgress({
        positionSec: 0,
        playbackStarted: false,
        explicitSeek: false,
        stoppedReported: false,
      })
    ).toBe(false);
    expect(
      shouldFlushProgress({
        positionSec: 0.4,
        playbackStarted: true,
        explicitSeek: false,
        stoppedReported: false,
      })
    ).toBe(true);
    expect(
      shouldFlushProgress({
        positionSec: 0,
        playbackStarted: false,
        explicitSeek: true,
        stoppedReported: false,
      })
    ).toBe(true);
    expect(
      shouldFlushProgress({
        positionSec: 1200,
        playbackStarted: true,
        explicitSeek: true,
        stoppedReported: true,
      })
    ).toBe(false);
  });

  it('uses targeted opacity/filter transitions instead of transition-all', () => {
    const html = renderToStaticMarkup(
      <VideoViewport
        source={{
          playbackInfo: null,
          loadingStream: false,
          fallbackImage: '/backdrop.jpg',
          quality: 'original',
        }}
        playback={{
          isPlaying: false,
          controlsVisible: true,
          touch: false,
          volume: 80,
          muted: false,
          playbackRate: 1,
          theaterMode: false,
          isFullscreen: false,
          playLock: null,
          seekRequest: null,
        }}
        subtitles={{
          selectedSubtitle: null,
          subtitleSize: 'normal',
          keepHonorifics: true,
          keepSoundDescriptions: true,
        }}
        callbacks={{
          onTogglePlay: () => {},
          onToggleFullscreen: () => {},
          onTimeUpdate: () => {},
          onDurationChange: () => {},
          onBufferedChange: () => {},
          onPlayingStateChange: () => {},
          onEnded: () => {},
          saveProgress: async () => {},
        }}
      />
    );

    expect(html).toContain('transition-[opacity,filter]');
    expect(html).not.toContain('transition-all');
  });
});

describe('PlayerControls, PlayerMenus, and AniListPanel UI polish', () => {
  it('renders accessible labels on icon buttons and clamps popover height', () => {
    const html = renderToStaticMarkup(
      <PlayerControls
        menusRef={createRef()}
        timeline={{
          currentTime: 120,
          durationSec: 1400,
          onSeekSec: () => {},
        }}
        playback={{
          isPlaying: false,
          playLock: null,
          volume: 80,
          muted: false,
          onTogglePlay: () => {},
          onSkipDelta: () => {},
          onToggleMute: () => {},
          onChangeVolume: () => {},
        }}
        menus={{
          openMenu: 'settings',
          onToggleMenu: () => {},
          subtitles: {
            options: [
              { id: 'off', label: 'Off' },
              { id: '1', label: 'English' },
            ],
            track: '1',
            size: 'normal',
            keepHonorifics: true,
            keepSoundDescriptions: true,
            onSelect: () => {},
            onSelectSize: () => {},
            onToggleHonorifics: () => {},
            onToggleSoundDescriptions: () => {},
          },
          audio: {
            options: [
              { id: '1', label: 'Japanese' },
              { id: '2', label: 'English' },
            ],
            track: '1',
            onSelect: () => {},
          },
          settings: {
            quality: 'original',
            speedIdx: 1,
            autoSkipSegments: true,
            skipRecaps: false,
            autoNext: true,
            onSelectQuality: () => {},
            onSelectSpeedIdx: () => {},
            onToggleAutoSkipSegments: () => {},
            onToggleSkipRecaps: () => {},
            onToggleAutoNext: () => {},
          },
        }}
        chrome={{
          visible: true,
          theaterMode: false,
          isFullscreen: false,
          onToggleTheater: () => {},
          onToggleFullscreen: () => {},
          onScreenshot: () => {},
        }}
      />
    );

    expect(html).toContain('aria-label="Play"');
    expect(html).toContain('aria-label="Back 10 seconds"');
    expect(html).toContain('aria-label="Forward 10 seconds"');
    expect(html).toContain('aria-label="Mute"');
    expect(html).toContain('aria-label="Theater Mode"');
    expect(html).toContain('aria-label="Fullscreen"');
    expect(html).toContain('aria-label="Audio Track: Japanese"');
    expect(html).toContain('aria-label="Playback Settings"');
    expect(html).toContain('max-h-[min(22rem,60dvh,calc(100%-3.5rem))]');
  });

  it('shows disconnected guidance in AniListPanel when token expires', () => {
    const mockSync = {
      match: null,
      loading: false,
      error: 'AniList token expired or revoked. Please reconnect.',
      disconnected: true,
      busy: false,
      synced: false,
      canSync: false,
      thresholdReached: false,
      syncNow: () => {},
      choose: () => {},
      forget: () => {},
      showEntry: () => {},
      reload: () => {},
      search: async () => [],
    } satisfies ReturnType<typeof useAniListSync>;

    const html = renderToStaticMarkup(
      <AniListPanel
        title="Quiet Garden"
        sync={mockSync}
        isMovie={false}
        autoSync={true}
        thresholdPct={90}
        open={true}
        onToggle={() => {}}
      />
    );

    expect(html).toContain('AniList token expired or revoked. Please reconnect.');
  });
});
