import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { playbackApi } from '../../../api/playbackApi';
import { createEpisode, createPlaybackInfo, createSync, createUser } from '../../../hooks/__tests__/watchFixtures';
import { createItem } from '../../../utils/__tests__/fixtures';
import { DOUBLE_TAP_MS, SKIP_CHAIN_MS } from '../../../utils/playerTaps';
import * as videoViewport from '../VideoViewport';
import { WatchView } from '../WatchView';

const show = createItem({
  id: 'show-1',
  jellyfinId: 'series-1',
  isDetailLoaded: true,
  episodes: [createEpisode(1), createEpisode(2)],
});

function setVideoState(video: HTMLVideoElement, state: Partial<HTMLVideoElement>) {
  for (const [key, value] of Object.entries(state)) {
    Object.defineProperty(video, key, { value, configurable: true, writable: true });
  }
}

/** The whole player with its real hooks. Only the server and the video itself are not real. */
async function openPlayer(input: 'touch' | 'mouse') {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: input === 'touch' && query.includes('coarse'),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  const actions = {
    onBackToDetail: vi.fn(),
    onWatchProgress: vi.fn(),
    onSaveProgress: vi.fn(() => Promise.resolve()),
    onOpenReleases: vi.fn(),
    onUpdateProfile: vi.fn(),
    onSaveRooms: vi.fn(),
    onNotify: vi.fn(),
  };
  const { container } = render(
    <WatchView
      item={show}
      currentUser={createUser()}
      sync={createSync()}
      initial={{ season: 1, episode: 1 }}
      externalPlayer={{
        hasExternalPlayers: false, startInMpv: false, onRequireMpv: () => true, onLaunchExternalMpv: vi.fn(),
      }}
      actions={actions}
    />
  );
  await act(() => vi.advanceTimersByTimeAsync(0));
  const video = container.querySelector('video')!;
  setVideoState(video, { readyState: 4, currentTime: 100, duration: 1440 });
  fireEvent.playing(video);
  fireEvent.timeUpdate(video);
  return { video, actions };
}

describe('WatchView', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockReturnValue();
    vi.spyOn(playbackApi, 'getInfo').mockImplementation((itemId) =>
      Promise.resolve(
        createPlaybackInfo({
          itemId,
          audioTracks: [
            { index: 1, label: 'Japanese', language: 'jpn', codec: 'aac', isDefault: true },
            { index: 2, label: 'English', language: 'eng', codec: 'aac', isDefault: false },
          ],
        })
      )
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('names every icon button and says what it does now', async () => {
    await openPlayer('mouse');
    for (const name of [
      'Pause', 'Back 10 seconds', 'Forward 10 seconds', 'Mute', 'Theater Mode', 'Fullscreen',
      'Audio Track: Japanese', 'Playback Settings',
    ]) {
      expect(screen.getByRole('button', { name })).toBeTruthy();
    }
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
    expect(screen.getByTitle('Play (Space)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Mute' }));
    expect(screen.getByRole('button', { name: 'Unmute' })).toBeTruthy();
  });

  it('shows the new time without rendering the video again', async () => {
    const renderVideo = vi.spyOn(videoViewport, 'VideoViewport');
    const { video } = await openPlayer('mouse');
    setVideoState(video, { currentTime: 101 });
    fireEvent.timeUpdate(video);
    renderVideo.mockClear();
    setVideoState(video, { currentTime: 125 });
    fireEvent.timeUpdate(video);
    expect(screen.getByText('02:05')).toBeTruthy();
    expect(renderVideo).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(renderVideo).toHaveBeenCalled();
  });

  it('jumps from where the video is, by button and by key', async () => {
    const { video, actions } = await openPlayer('mouse');
    fireEvent.click(screen.getByRole('button', { name: 'Forward 10 seconds' }));
    expect(video.currentTime).toBe(110);
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(video.currentTime).toBe(100);
    expect(actions.onSaveProgress).toHaveBeenLastCalledWith(
      show,
      expect.objectContaining({ itemId: 'ep-1', positionSec: 100 })
    );
  });

  it('starts at double speed only while Space is held', async () => {
    const { video } = await openPlayer('mouse');
    fireEvent.keyDown(window, { code: 'Space', key: ' ' });
    act(() => vi.advanceTimersByTime(300));
    expect(video.playbackRate).toBe(2);
    // A render in between must not end it
    setVideoState(video, { currentTime: 130 });
    fireEvent.timeUpdate(video);
    expect(video.playbackRate).toBe(2);
    fireEvent.keyUp(window, { code: 'Space', key: ' ' });
    expect(video.playbackRate).toBe(1);
    expect(screen.getByRole('button', { name: 'Pause' })).toBeTruthy();
  });

  describe('with fingers', () => {
    const WIDTH = 1000;
    const surface = () => screen.getByTestId('player-touch-surface');
    const tap = (clientX: number) => fireEvent.click(surface(), { clientX });
    /** Hidden controls let every tap through to the picture. */
    const areControlsShown = () =>
      !screen.getByRole('slider', { name: 'Seek playback' }).parentElement!.className.includes('pointer-events-none');

    async function openTouchPlayer() {
      const opened = await openPlayer('touch');
      vi.spyOn(surface(), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, WIDTH, 500));
      return opened;
    }

    it('shows and hides the controls with one tap, and never pauses', async () => {
      await openTouchPlayer();
      expect(areControlsShown()).toBe(true);
      tap(WIDTH / 2);
      expect(areControlsShown()).toBe(false);
      // At the side a second tap could follow
      tap(WIDTH * 0.9);
      expect(areControlsShown()).toBe(false);
      act(() => vi.advanceTimersByTime(DOUBLE_TAP_MS));
      expect(areControlsShown()).toBe(true);
      expect(screen.getByRole('button', { name: 'Pause' })).toBeTruthy();
    });

    it('skips with two taps at a side, and again with every further one', async () => {
      const { video } = await openTouchPlayer();
      tap(WIDTH * 0.9);
      tap(WIDTH * 0.9);
      expect(video.currentTime).toBe(110);
      expect(screen.getByText('10s')).toBeTruthy();
      tap(WIDTH * 0.9);
      expect(video.currentTime).toBe(120);
      expect(screen.getByText('20s')).toBeTruthy();
      act(() => vi.advanceTimersByTime(SKIP_CHAIN_MS));
      expect(screen.queryByText('20s')).toBeNull();
      tap(WIDTH * 0.1);
      tap(WIDTH * 0.1);
      expect(video.currentTime).toBe(110);
    });

    it('plays at double speed while a finger rests on the picture', async () => {
      const { video } = await openTouchPlayer();
      fireEvent.pointerDown(surface());
      act(() => vi.advanceTimersByTime(500));
      expect(video.playbackRate).toBe(2);
      const wasShown = areControlsShown();
      fireEvent.pointerUp(surface());
      tap(WIDTH / 2);
      expect(video.playbackRate).toBe(1);
      expect(areControlsShown()).toBe(wasShown);
    });

    it('seeks once a drag ends and keeps the controls for a moment after it', async () => {
      const { video } = await openTouchPlayer();
      const seekBar = screen.getByRole('slider', { name: 'Seek playback' });
      vi.spyOn(seekBar, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, WIDTH, 36));
      const at = (clientX: number) => ({ clientX, pointerType: 'touch', pointerId: 1, buttons: 1 });
      fireEvent.pointerDown(seekBar, at(100));
      act(() => vi.advanceTimersByTime(5000));
      fireEvent.pointerMove(seekBar, at(500));
      // The video goes on below the finger, and must not pull the bar back
      fireEvent.timeUpdate(video);
      expect(video.currentTime).toBe(100);
      expect(seekBar.getAttribute('aria-valuenow')).toBe('50');
      fireEvent.pointerUp(seekBar, at(500));
      expect(video.currentTime).toBe(720);
      act(() => vi.advanceTimersByTime(2000));
      expect(areControlsShown()).toBe(true);
      act(() => vi.advanceTimersByTime(1000));
      expect(areControlsShown()).toBe(false);
    });
  });
});
