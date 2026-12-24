import { describe, expect, it } from 'vitest';
import { ApiError } from '../../api/client';
import {
  buildAniListSyncKey,
  createScrobbleCoordinator,
  isAniListDisconnectedError,
} from '../useAniListSync';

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
        new ApiError('AniList token expired or revoked. Please reconnect.', 401)
      )
    ).toBe(true);
    expect(isAniListDisconnectedError(new ApiError('AniList is not connected', 409))).toBe(true);
    expect(isAniListDisconnectedError(new ApiError('Not authenticated', 401))).toBe(false);
    expect(isAniListDisconnectedError(new ApiError('AniList is unavailable', 502))).toBe(false);
    expect(isAniListDisconnectedError(new Error('Network down'))).toBe(false);
  });
});
