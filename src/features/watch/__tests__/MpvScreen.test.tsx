import type { ContextType } from 'react';
import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MpvScreenOptions } from '../../../hooks/useMpvScreen';
import { useMpvScreen } from '../../../hooks/useMpvScreen';
import { createPlaybackInfo } from '../../../hooks/__tests__/watchFixtures';
import { MpvScreen } from '../MpvScreen';
import type { WatchPlayer } from '../WatchPlayerContext';
import { WatchLiveContext, WatchPlayerContext } from '../WatchPlayerContext';

vi.mock('../../../hooks/useMpvScreen', () => ({
  useMpvScreen: vi.fn(),
}));

const mockedUseMpvScreen = vi.mocked(useMpvScreen);

interface RenderCase {
  progressDirty: boolean;
  currentTime: number;
  resumeSec: number;
  startSec?: number;
  seekRequest: { sec: number; nonce: number; save?: boolean } | null;
}

function renderMpvScreen(params: RenderCase): MpvScreenOptions {
  const chosenInfo = createPlaybackInfo({ resumeSec: params.resumeSec });
  const watch = {
    item: { category: 'anime', backdrop: '' },
    currentUser: { preferredSubs: 'on' },
    sync: { connected: true, sendAction: vi.fn(), reportLoading: vi.fn() },
    epState: {
      playableJellyfinId: chosenInfo.itemId,
      currentEpisode: { number: 2, still: '' },
      playingSeason: 1,
    },
    stream: {
      chosenInfo,
      pickedTracksRef: { current: {} },
      startSec: params.startSec ?? 0,
      durationSec: 1440,
      selectedAudioIdx: undefined,
      selectedSubIdx: null,
      acceptsEvent: () => true,
    },
    player: {
      isPlaying: true,
      playbackRate: 1,
      setIsPlaying: vi.fn(),
      setCurrentTime: vi.fn(),
    },
    party: { inWatchParty: true, syncRate: 1, playLock: null },
    syncState: { syncFileName: 'Show - S01E02', mpvPopups: [] },
    skipProgress: {
      seekRequest: params.seekRequest,
      progressDirtyRef: { current: params.progressDirty },
      saveProgress: vi.fn(() => Promise.resolve()),
      handleEnded: vi.fn(),
    },
    subtitleLanguage: { codes: ['eng'] },
    controls: { mpvPositionRef: { current: 0 } },
    externalPlayer: { onLaunchExternalMpv: vi.fn() },
    actions: { onNotify: vi.fn() },
    leaveMpv: vi.fn(),
    currentPosition: () => params.currentTime,
  } as unknown as WatchPlayer;

  const live = {
    currentTime: params.currentTime,
    bufferedPct: 0,
  } as unknown as NonNullable<ContextType<typeof WatchLiveContext>>;

  render(
    <WatchPlayerContext.Provider value={watch}>
      <WatchLiveContext.Provider value={live}>
        <MpvScreen />
      </WatchLiveContext.Provider>
    </WatchPlayerContext.Provider>
  );

  const lastCall = mockedUseMpvScreen.mock.calls.at(-1);
  if (!lastCall) throw new Error('useMpvScreen was not called');
  return lastCall[0];
}

describe('MpvScreen startSec resolution', () => {
  beforeEach(() => mockedUseMpvScreen.mockReset());

  it('opens MPV at currentTime when the viewer watched past an earlier seekRequest', () => {
    const options = renderMpvScreen({
      progressDirty: true,
      currentTime: 345,
      resumeSec: 600,
      seekRequest: { sec: 0, nonce: 1, save: false },
    });
    expect(options.startSec).toBe(345);
  });

  it('opens MPV at 0 on a fresh Syncplay episode switch with seekRequest sec 0', () => {
    const options = renderMpvScreen({
      progressDirty: false,
      currentTime: 0,
      resumeSec: 600,
      seekRequest: { sec: 0, nonce: 1, save: false },
    });
    expect(options.startSec).toBe(0);
  });

  it('falls back to resumeSec when there is no seekRequest and no local progress', () => {
    const options = renderMpvScreen({
      progressDirty: false,
      currentTime: 0,
      resumeSec: 600,
      seekRequest: null,
    });
    expect(options.startSec).toBe(600);
  });
});
