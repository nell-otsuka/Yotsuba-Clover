import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AniListMatchResponse, AniListMedia } from '../../api/anilistApi';
import { anilistApi } from '../../api/anilistApi';
import { ApiError } from '../../api/client';
import {
  buildAniListSyncKey,
  createScrobbleCoordinator,
  isAniListDisconnectedError,
  useAniListSync,
} from '../useAniListSync';
import { createDeferred } from './watchFixtures';

describe('createScrobbleCoordinator', () => {
  it('dedupes concurrent calls for the same episode', () => {
    const coord = createScrobbleCoordinator();
    expect(coord.canStart('tmdb-tv-1:1:3', false, 1000)).toBe(true);
    coord.markStart('tmdb-tv-1:1:3');

    // Concurrent auto and manual calls are blocked while in flight
    expect(coord.canStart('tmdb-tv-1:1:3', false, 1100)).toBe(false);
    expect(coord.canStart('tmdb-tv-1:1:3', true, 1100)).toBe(false);

    // A different episode is allowed
    expect(coord.canStart('tmdb-tv-1:1:4', false, 1100)).toBe(true);
  });

  it('allows immediate manual retry and delayed auto retry after failure', () => {
    const coord = createScrobbleCoordinator();
    coord.markStart('ep-1');
    coord.markFailure('ep-1', 1000);
    coord.markDone('ep-1');

    // Auto retry waits during cooldown so it cannot spin in a loop
    expect(coord.canStart('ep-1', false, 5000)).toBe(false);
    // Manual retry is allowed immediately after failure
    expect(coord.canStart('ep-1', true, 5000)).toBe(true);
    // Auto retry is allowed once cooldown passes
    expect(coord.canStart('ep-1', false, 31_000)).toBe(true);

    // Success clears the failure cooldown
    coord.markStart('ep-1');
    coord.markSuccess('ep-1');
    coord.markDone('ep-1');
    expect(coord.canStart('ep-1', false, 31_100)).toBe(true);
  });

  it('clears in-flight and cooldown state on reset for choose and forget', () => {
    const coord = createScrobbleCoordinator();
    coord.markStart('tmdb-tv-1:1:3:100');
    coord.markFailure('tmdb-tv-1:1:3:100', 1000);

    expect(coord.canStart('tmdb-tv-1:1:3:100', false, 2000)).toBe(false);
    coord.reset();
    expect(coord.canStart('tmdb-tv-1:1:3:100', false, 2000)).toBe(true);
  });
});

describe('useAniListSync helpers', () => {
  it('keys synced state by episode and AniList media id', () => {
    expect(buildAniListSyncKey('tmdb-tv-42:1', 3, 1001)).toBe('tmdb-tv-42:1:3:1001');
    expect(buildAniListSyncKey('tmdb-tv-42:1', 3, 2002)).toBe('tmdb-tv-42:1:3:2002');
    expect(buildAniListSyncKey('tmdb-tv-42:1', 3, null)).toBeNull();
    expect(buildAniListSyncKey('tmdb-tv-42:1', 3, undefined)).toBeNull();
  });

  it('distinguishes AniList token/connection errors from app session 401 errors', () => {
    expect(
      isAniListDisconnectedError(
        new ApiError('AniList signed you out. Connect it again in Settings.', 401, true)
      )
    ).toBe(true);
    expect(isAniListDisconnectedError(new ApiError('AniList is not connected', 409))).toBe(true);
    expect(isAniListDisconnectedError(new ApiError('Not authenticated', 401))).toBe(false);
    expect(isAniListDisconnectedError(new ApiError('AniList is unavailable', 502))).toBe(false);
    expect(isAniListDisconnectedError(new Error('Network down'))).toBe(false);
  });
});

describe('useAniListSync', () => {
  afterEach(() => vi.restoreAllMocks());

  const matchOf = (id: number): AniListMatchResponse => ({
    state: 'confirmed',
    partKey: 'tmdb-tv-1:1',
    media: { id, episodes: 12 } as AniListMedia,
  });

  async function renderSync() {
    vi.spyOn(anilistApi, 'getMatch').mockResolvedValue(matchOf(1));
    const onNotify = vi.fn();
    const onChanged = vi.fn();
    const onDisconnected = vi.fn();
    const view = renderHook(
      ({ enabled, episode }) =>
        useAniListSync({
          enabled,
          query: { key: 'tmdb-tv-1:1', title: 'Sample Show', season: 1, episode, isMovie: false },
          autoSync: false,
          watchedPct: 0,
          onNotify,
          onChanged,
          onDisconnected,
        }),
      { initialProps: { enabled: true, episode: 1 } }
    );
    await waitFor(() => expect(view.result.current.match?.media?.id).toBe(1));
    return { ...view, onNotify, onChanged, onDisconnected };
  }

  it('is free again when AniList is turned off while something is saved', async () => {
    const { result, rerender, onNotify, onChanged } = await renderSync();
    const save = createDeferred<{ ok: boolean }>();
    vi.spyOn(anilistApi, 'setMatch').mockReturnValue(save.promise);
    act(() => result.current.choose(2));
    expect(result.current.busy).toBe(true);
    rerender({ enabled: false, episode: 1 });
    expect(result.current.busy).toBe(false);
    await act(async () => save.reject(new Error('Too late')));
    expect(result.current).toMatchObject({ busy: false, match: null });
    expect(onNotify).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('counts only the last of two choices', async () => {
    const { result, onNotify, onChanged } = await renderSync();
    const first = createDeferred<{ ok: boolean }>();
    vi.spyOn(anilistApi, 'setMatch').mockReturnValueOnce(first.promise).mockResolvedValue({ ok: true });
    act(() => result.current.choose(2));
    vi.mocked(anilistApi.getMatch).mockResolvedValue(matchOf(3));
    await act(async () => result.current.choose(3));
    await act(async () => first.reject(new Error('Too late')));
    expect(result.current.match?.media?.id).toBe(3);
    expect(result.current.busy).toBe(false);
    expect(onNotify).not.toHaveBeenCalled();
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('frees the panel after a sync that a new choice made pointless', async () => {
    const { result } = await renderSync();
    const sync = createDeferred<{ ok: boolean }>();
    vi.spyOn(anilistApi, 'scrobble').mockReturnValue(sync.promise as ReturnType<typeof anilistApi.scrobble>);
    vi.spyOn(anilistApi, 'removeMatch').mockResolvedValue({ ok: true });
    act(() => result.current.syncNow());
    expect(result.current.busy).toBe(true);
    await act(async () => result.current.forget());
    expect(result.current.busy).toBe(false);
  });

  it('says once that an episode is sent later', async () => {
    const { result, onNotify } = await renderSync();
    const kept = { mediaId: 1, title: 'Sample Show', progress: 1, status: null, changed: false, isKept: true };
    const send = vi.spyOn(anilistApi, 'scrobble').mockResolvedValue({ ok: true, result: kept });
    await act(async () => result.current.syncNow());
    expect(send).toHaveBeenCalledTimes(1);
    expect(onNotify).toHaveBeenCalledExactlyOnceWith(
      'AniList Does Not Answer', 'What you watched is sent later', 'neutral'
    );
    expect(result.current.synced).toBe(true);
  });

  it('stops loading when AniList is no longer connected', async () => {
    const { result, onDisconnected } = await renderSync();
    vi.mocked(anilistApi.getMatch).mockRejectedValue(new ApiError('AniList is not connected', 409));
    await act(async () => result.current.reload());
    expect(result.current).toMatchObject({ disconnected: true, loading: false, busy: false });
    expect(onDisconnected).toHaveBeenCalledTimes(1);
  });

  it('brings the entry back when a choice was not saved', async () => {
    const { result, onNotify } = await renderSync();
    vi.spyOn(anilistApi, 'setMatch').mockRejectedValue(new Error('No answer'));
    await act(async () => result.current.choose(2));
    expect(result.current.match?.media?.id).toBe(1);
    expect(onNotify).toHaveBeenCalledWith('Could Not Save AniList Entry', 'No answer', 'warning');
  });
});
