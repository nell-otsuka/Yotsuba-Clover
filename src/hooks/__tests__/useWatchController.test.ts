import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { playbackApi } from '../../api/playbackApi';
import { createItem } from '../../utils/__tests__/fixtures';
import type { SyncplayPlayerBinding } from '../useSyncplay';
import type { WatchControllerInput } from '../useWatchController';
import { useWatchController } from '../useWatchController';
import { createEpisode, createPlaybackInfo, createSync, createUser } from './watchFixtures';

const show = createItem({
  id: 'show-1',
  jellyfinId: 'series-1',
  isDetailLoaded: true,
  episodes: [createEpisode(1), createEpisode(2), createEpisode(3)],
});

function createInput(patch: Partial<WatchControllerInput> = {}): WatchControllerInput {
  return {
    item: show,
    currentUser: createUser(),
    sync: createSync(),
    season: 1,
    episode: 1,
    startInMpv: false,
    onEpisodeChange: vi.fn(),
    onWatchProgress: vi.fn(),
    onSaveProgress: vi.fn(() => Promise.resolve()),
    onUpdateProfile: vi.fn(),
    onNotify: vi.fn(),
    ...patch,
  };
}

async function open(input: WatchControllerInput) {
  const view = renderHook((props: WatchControllerInput) => useWatchController(props), { initialProps: input });
  await waitFor(() => expect(view.result.current.stream.chosenInfo).not.toBeNull());
  return view;
}

describe('useWatchController', () => {
  beforeEach(() => {
    vi.spyOn(playbackApi, 'getInfo').mockImplementation((itemId) =>
      Promise.resolve(createPlaybackInfo({ itemId, outro: { startSec: 1380, endSec: 1440 } }))
    );
  });
  afterEach(() => vi.restoreAllMocks());

  it('plays at the speed the room asks for right away and locks the speed', async () => {
    const bound: { player: SyncplayPlayerBinding | null } = { player: null };
    const sync = createSync({
      connected: true,
      bindPlayer: (binding) => {
        if (binding) bound.player = binding;
      },
    });
    const view = await open(createInput({ sync }));
    act(() => view.result.current.player.setSpeedIdx(4));
    expect(view.result.current.player.playbackRate).toBe(1);

    act(() => bound.player?.onCommand({ rate: 0.95 }));
    expect(view.result.current.player.playbackRate).toBe(0.95);
  });

  it('follows a pick that was waiting when the player opened', async () => {
    const sync = createSync({
      connected: true,
      bindPlayer: (binding) =>
        binding?.onPicked?.({
          username: 'Rin', itemId: 'show-1', season: 1, episode: 3, label: 'Episode 3', chosen: true,
        }),
    });
    const view = await open(createInput({ sync }));
    expect(view.result.current.epState.epNum).toBe(3);
  });

  it('waits for the room before it starts by itself', async () => {
    const locked = await open(createInput({ sync: createSync({ connected: true, isReady: false }) }));
    expect(locked.result.current.player.isPlaying).toBe(false);
    const alone = await open(createInput());
    expect(alone.result.current.player.isPlaying).toBe(true);
  });

  it('saves the episode on screen when the address opens another one', async () => {
    const input = createInput();
    const view = await open(input);
    act(() => {
      view.result.current.skipProgress.progressDirtyRef.current = true;
      view.result.current.player.setCurrentTime(300);
    });
    view.rerender({ ...input, episode: 2 });
    expect(input.onWatchProgress).toHaveBeenCalledWith(
      show,
      expect.objectContaining({ positionSec: 300, seasonNumber: 1, episodeNumber: 1 })
    );
    await waitFor(() => expect(view.result.current.epState.epNum).toBe(2));
  });

  it('does not save the time of the last video for an episode picked in the player', async () => {
    const input = createInput();
    const view = await open(input);
    act(() => view.result.current.selectEpisode(2));
    vi.mocked(input.onWatchProgress).mockClear();
    act(() => {
      view.result.current.skipProgress.progressDirtyRef.current = true;
    });
    view.rerender({ ...input, episode: 2 });
    expect(input.onWatchProgress).not.toHaveBeenCalled();
  });

  it('saves an episode as finished once when its outro is skipped while paused', async () => {
    const input = createInput();
    const view = await open(input);
    act(() => {
      view.result.current.player.setIsPlaying(false);
      view.result.current.player.setCurrentTime(1390);
    });
    act(() => view.result.current.skipProgress.skipAction?.onClick());
    expect(input.onSaveProgress).toHaveBeenCalledTimes(1);
    expect(input.onSaveProgress).toHaveBeenCalledWith(
      show,
      expect.objectContaining({ itemId: 'ep-1', positionSec: 1440, stopped: true })
    );

    // The player that is left reports where it was
    const report = { itemId: 'ep-1', mediaSourceId: 'src-1', positionSec: 1390, isPaused: true, stopped: true };
    const sendWhileClosing = vi.spyOn(playbackApi, 'reportProgress').mockResolvedValue({ ok: true });
    await act(() => view.result.current.skipProgress.saveProgress(report));
    await act(() => view.result.current.skipProgress.saveProgress(report, true));
    expect(input.onSaveProgress).toHaveBeenCalledTimes(1);
    expect(sendWhileClosing).not.toHaveBeenCalled();
    expect(view.result.current.epState.epNum).toBe(2);

    act(() => view.result.current.selectEpisode(1));
    await act(() => view.result.current.skipProgress.saveProgress({ ...report, positionSec: 100 }));
    expect(input.onSaveProgress).toHaveBeenCalledTimes(2);
  });

  it('keeps the tracks picked by hand for the next episode, and those on screen when the list changes', async () => {
    const audio = (index: number, language: string) => ({
      index, label: language, language, codec: 'aac', isDefault: index === 1,
    });
    // The numbers differ between files
    vi.mocked(playbackApi.getInfo).mockImplementation((itemId) =>
      Promise.resolve(createPlaybackInfo({
        itemId, audioTracks: itemId === 'ep-1' ? [audio(1, 'jpn'), audio(2, 'eng')] : [audio(1, 'eng'), audio(2, 'jpn')],
      }))
    );
    const input = createInput();
    const view = await open(input);
    expect(view.result.current.stream.selectedAudioIdx).toBe(1);
    act(() => view.result.current.stream.selectAudio('2'));
    view.rerender({ ...input, subtitlesVersion: 1 });
    await waitFor(() => expect(playbackApi.getInfo).toHaveBeenCalledTimes(2));
    expect(view.result.current.stream.selectedAudioIdx).toBe(2);

    act(() => view.result.current.selectEpisode(2));
    await waitFor(() => expect(view.result.current.stream.chosenInfo?.itemId).toBe('ep-2'));
    expect(view.result.current.stream.selectedAudioIdx).toBe(1);
  });

  it('starts an initiator Syncplay episode switch at 0s and sends pick before sendAction(0)', async () => {
    vi.mocked(playbackApi.getInfo).mockImplementation((itemId) =>
      Promise.resolve(createPlaybackInfo({ itemId, resumeSec: itemId === 'ep-2' ? 600 : 0 }))
    );
    const callOrder: string[] = [];
    const sync = createSync({
      connected: true,
      pick: vi.fn(() => { callOrder.push('pick'); }),
      sendAction: vi.fn(() => { callOrder.push('sendAction'); }),
    });
    const view = await open(createInput({ sync }));

    act(() => view.result.current.selectEpisode(2));
    expect(callOrder).toEqual(['pick', 'sendAction']);
    expect(sync.sendAction).toHaveBeenCalledWith(0, expect.any(Boolean), true);

    await waitFor(() => expect(view.result.current.stream.chosenInfo?.itemId).toBe('ep-2'));
    expect(view.result.current.stream.chosenInfo?.resumeSec).toBe(600);
    expect(view.result.current.skipProgress.seekRequest).toMatchObject({ sec: 0, save: false });
  });

  it('starts a follower Syncplay episode switch at 0s even when the target episode has resumeSec', async () => {
    vi.mocked(playbackApi.getInfo).mockImplementation((itemId) =>
      Promise.resolve(createPlaybackInfo({ itemId, resumeSec: itemId === 'ep-2' ? 600 : 0 }))
    );
    const bound: { player: SyncplayPlayerBinding | null } = { player: null };
    const sync = createSync({
      connected: true,
      bindPlayer: (binding) => {
        if (binding) bound.player = binding;
      },
    });
    const view = await open(createInput({ sync }));

    act(() =>
      bound.player?.onPicked({
        username: 'Rin', itemId: 'show-1', season: 1, episode: 2, label: 'Episode 2', chosen: true,
      })
    );

    await waitFor(() => expect(view.result.current.stream.chosenInfo?.itemId).toBe('ep-2'));
    expect(view.result.current.stream.chosenInfo?.resumeSec).toBe(600);
    expect(view.result.current.skipProgress.seekRequest).toMatchObject({ sec: 0, save: false });
  });

  it('pauses the room when the last episode ends, so it does not start again', async () => {
    const sync = createSync({ connected: true });
    const view = await open(createInput({ sync, episode: 3 }));
    act(() => view.result.current.skipProgress.handleEnded());
    expect(sync.sendAction).toHaveBeenCalledWith(1440, true, false);
  });

  it('leaves the room alone when the episode that plays is chosen again', async () => {
    const sync = createSync({ connected: true });
    const view = await open(createInput({ sync }));
    act(() => view.result.current.selectEpisode(1));
    expect(sync.pick).not.toHaveBeenCalled();
    expect(sync.sendAction).not.toHaveBeenCalled();
  });

  it('opens where the room is when loading works only on Try Again', async () => {
    const sync = createSync({ connected: true });
    const view = await open(createInput({ sync }));
    vi.mocked(playbackApi.getInfo).mockRejectedValueOnce(new Error('offline'));
    act(() => view.result.current.selectEpisode(2));
    await waitFor(() => expect(view.result.current.stream.streamError).not.toBeNull());
    vi.mocked(playbackApi.getInfo).mockImplementation((itemId) =>
      Promise.resolve(createPlaybackInfo({ itemId, resumeSec: 600 }))
    );
    act(() => view.result.current.stream.retryStream());
    await waitFor(() => expect(view.result.current.stream.chosenInfo?.itemId).toBe('ep-2'));
    expect(view.result.current.skipProgress.seekRequest).toMatchObject({ sec: 0, save: false });
  });

  it('keeps the saved position of an episode opened after leaving the room', async () => {
    const item = createItem({
      ...show, episodes: [createEpisode(1), { ...createEpisode(2), jellyfinEpisodeId: 'ep-1' }, createEpisode(3)],
    });
    const input = createInput({ item, sync: createSync({ connected: true }) });
    const view = await open(input);
    act(() => view.result.current.selectEpisode(2));
    view.rerender({ ...input, sync: createSync() });
    act(() => view.result.current.selectEpisode(3));
    await waitFor(() => expect(view.result.current.stream.chosenInfo?.itemId).toBe('ep-3'));
    expect(view.result.current.skipProgress.seekRequest).toBeNull();
  });
});
