import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { scheduleApi } from '../../api/arrApi';
import { ApiError } from '../../api/client';
import { libraryApi } from '../../api/libraryApi';
import type { MediaItem, UserAccount } from '../../types';
import {
  buildDeletedTitlePatch,
  buildRemovedCatalogPatch,
  createPerTitleSeqTracker,
  createSessionRequestTracker,
  isNoAnswer,
  mergeRefreshedItem,
  useLibrary,
} from '../useLibrary';

function makeItem(overrides: Partial<MediaItem> = {}): MediaItem {
  return {
    id: 'jf-1',
    jellyfinId: '1',
    tmdbId: 100,
    category: 'anime',
    format: 'anime-series',
    title: 'Sample Series',
    year: '2025',
    rating: 8.4,
    poster: '/poster.jpg',
    backdrop: '/backdrop.jpg',
    overview: 'Synopsis',
    genres: ['Drama'],
    runtimeMin: 24,
    seasonsCount: 1,
    episodesCount: 12,
    releaseStatus: 'Releasing',
    studio: 'Studio Old',
    studios: ['Studio Old'],
    libraryStatus: 'ready',
    inWatchlist: true,
    cast: [],
    ...overrides,
  };
}

describe('mergeRefreshedItem', () => {
  it('prefers fresh server metadata over stale cached values', () => {
    const old = makeItem({
      seasonsCount: 1,
      episodesCount: 12,
      releaseStatus: 'Releasing',
      studio: 'Studio Old',
      studios: ['Studio Old'],
      releaseDate: '2025-01-10',
    });
    const fresh = makeItem({
      seasonsCount: 2,
      episodesCount: 24,
      releaseStatus: 'Finished',
      studio: 'Studio Fresh',
      studios: ['Studio Fresh'],
      releaseDate: '2025-01-12',
    });

    const merged = mergeRefreshedItem(old, fresh, false);

    expect(merged.seasonsCount).toBe(2);
    expect(merged.episodesCount).toBe(24);
    expect(merged.releaseStatus).toBe('Finished');
    expect(merged.studio).toBe('Studio Fresh');
    expect(merged.studios).toEqual(['Studio Fresh']);
    expect(merged.releaseDate).toBe('2025-01-12');
  });

  it('falls back to old metadata only when fresh fields are missing or empty', () => {
    const old = makeItem({
      seasonsCount: 2,
      episodesCount: 24,
      releaseStatus: 'Finished',
      studio: 'MAPPA',
      studios: ['MAPPA'],
      releaseDate: '2024-10-01',
    });
    const fresh = makeItem({
      seasonsCount: undefined,
      episodesCount: undefined,
      releaseStatus: '',
      studio: '',
      studios: undefined,
      releaseDate: '',
    });

    const merged = mergeRefreshedItem(old, fresh, false);

    expect(merged.seasonsCount).toBe(2);
    expect(merged.episodesCount).toBe(24);
    expect(merged.releaseStatus).toBe('Finished');
    expect(merged.studio).toBe('MAPPA');
    expect(merged.studios).toEqual(['MAPPA']);
    expect(merged.releaseDate).toBe('2024-10-01');
  });

  it('preserves lazy-hydrated episodes and cast when fresh omits them', () => {
    const episodes = [
      {
        number: 1,
        title: 'Ep 1',
        overview: '',
        durationMin: 24,
        airDate: '2025-01-10',
        still: '',
        downloaded: true,
        watched: false,
      },
    ];
    const cast = [{ name: 'Actor A', character: 'Lead', profile: null }];
    const old = makeItem({ episodes, cast });
    const fresh = makeItem({ episodes: undefined, cast: [] });

    const merged = mergeRefreshedItem(old, fresh, false);

    expect(merged.episodes).toEqual(episodes);
    expect(merged.cast).toEqual(cast);
  });

  it('keeps local watch fields only when keepLocalWatch is true', () => {
    const old = makeItem({
      resumeMinutes: 14,
      resumeSeason: 1,
      resumeEpisode: 3,
      lastPlayedAt: '2026-01-02T00:00:00.000Z',
    });
    const fresh = makeItem({
      resumeMinutes: 5,
      resumeSeason: 1,
      resumeEpisode: 2,
      lastPlayedAt: '2026-01-01T00:00:00.000Z',
    });

    const kept = mergeRefreshedItem(old, fresh, true);
    expect(kept.resumeMinutes).toBe(14);
    expect(kept.resumeEpisode).toBe(3);

    const replaced = mergeRefreshedItem(old, fresh, false);
    expect(replaced.resumeMinutes).toBe(5);
    expect(replaced.resumeEpisode).toBe(2);
  });

  it('keeps an AniList card joined map on refresh while still clearing TMDB mode joined', () => {
    const joined = { 0: { from: -40, to: 1, numbers: { 42: 1 } } };
    const cardOld = makeItem({ id: 'al-3', entryId: 3, libraryStatus: 'saved', seasonsCount: 1, joined });
    const cardFresh = makeItem({ id: 'al-3', entryId: 3, libraryStatus: 'saved', seasonsCount: 1, joined: undefined });
    expect(mergeRefreshedItem(cardOld, cardFresh, false).joined).toEqual(joined);

    const tmdbOld = makeItem({ id: 'jf-1', libraryStatus: 'ready', seasonsCount: 1, joined: { 1: { from: 1, to: 12 } } });
    const tmdbFresh = makeItem({ id: 'jf-1', libraryStatus: 'ready', seasonsCount: 2, joined: undefined });
    expect(mergeRefreshedItem(tmdbOld, tmdbFresh, false).joined).toBeUndefined();
  });
});

describe('useLibrary helpers and guards', () => {
  it('buildDeletedTitlePatch clears jellyfinId and resume fields while preserving artwork when omitted', () => {
    const installed = makeItem({
      jellyfinId: 'jf-42',
      resumeMinutes: 12,
      resumeSeason: 1,
      resumeEpisode: 4,
      lastPlayedAt: '2026-02-01T10:00:00Z',
      poster: '/existing-poster.jpg',
      backdrop: '/existing-backdrop.jpg',
      sizeGB: 14.5,
      artworkBytes: 2048,
      episodes: [
        {
          number: 1,
          season: 1,
          title: 'Ep 1',
          overview: '',
          durationMin: 24,
          airDate: '',
          still: '',
          downloaded: true,
          watched: true,
        },
      ],
    });

    const patch = buildDeletedTitlePatch(installed, {});
    expect(patch.jellyfinId).toBeUndefined();
    expect('jellyfinId' in patch).toBe(true);
    expect(patch.resumeMinutes).toBeUndefined();
    expect(patch.resumeSeason).toBeUndefined();
    expect(patch.resumeEpisode).toBeUndefined();
    expect(patch.lastPlayedAt).toBeUndefined();
    expect(patch.libraryStatus).toBe('saved');
    expect(patch.inWatchlist).toBe(true);
    expect(patch.sizeGB).toBe(0);
    expect(patch.poster).toBe('/existing-poster.jpg');
    expect(patch.backdrop).toBe('/existing-backdrop.jpg');
    expect(patch.artworkBytes).toBe(2048);
    expect(patch.episodes?.[0].downloaded).toBe(false);

    const updated = buildDeletedTitlePatch(installed, {
      poster: '/new-poster.jpg',
      backdrop: '/new-backdrop.jpg',
      artworkBytes: 4096,
    });
    expect(updated.poster).toBe('/new-poster.jpg');
    expect(updated.backdrop).toBe('/new-backdrop.jpg');
    expect(updated.artworkBytes).toBe(4096);
  });

  it('buildRemovedCatalogPatch clears artworkBytes and custom artwork URLs only', () => {
    const custom = makeItem({
      poster: '/api/library/custom-artwork/tv/100/poster.jpg',
      backdrop: '/api/library/custom-artwork/tv/100/backdrop.jpg',
      artworkBytes: 9000,
    });
    expect(buildRemovedCatalogPatch(custom)).toEqual({
      patch: {
        inWatchlist: false,
        libraryStatus: 'discover',
        artworkBytes: 0,
        poster: '',
        backdrop: '',
      },
      clearedArtwork: true,
    });

    const tmdb = makeItem({
      poster: 'https://image.tmdb.org/t/p/w500/poster.jpg',
      backdrop: 'https://image.tmdb.org/t/p/w1280/backdrop.jpg',
      artworkBytes: 0,
    });
    expect(buildRemovedCatalogPatch(tmdb)).toEqual({
      patch: {
        inWatchlist: false,
        libraryStatus: 'discover',
        artworkBytes: 0,
      },
      clearedArtwork: false,
    });
  });

  it('guards library and schedule requests against older responses and sign-out', () => {
    const tracker = createSessionRequestTracker();
    const first = tracker.start();
    const second = tracker.start();
    expect(first()).toBe(false);
    expect(second()).toBe(true);

    tracker.bumpSession();
    expect(second()).toBe(false);

    const afterLogin = tracker.start();
    expect(afterLogin()).toBe(true);
  });

  it('guards saveWatchProgress per title against out-of-order stopped responses', () => {
    const tracker = createPerTitleSeqTracker();
    const showAFirst = tracker.start('show-a');
    const showBFirst = tracker.start('show-b');
    const showASecond = tracker.start('show-a');

    expect(showAFirst()).toBe(false);
    expect(showASecond()).toBe(true);
    expect(showBFirst()).toBe(true);

    tracker.clear();
    expect(showASecond()).toBe(false);
    expect(showBFirst()).toBe(false);
  });

  it('keys refreshLibrary and refreshSchedule on userId instead of full currentUser object', async () => {
    const getLibrarySpy = vi.spyOn(libraryApi, 'getLibrary').mockResolvedValue({ items: [] });
    const getCalendarSpy = vi
      .spyOn(scheduleApi, 'getCalendar')
      .mockResolvedValue({ events: [], isComplete: true });
    const notify = vi.fn();
    const userA = { id: 'u1', displayName: 'Mika', role: 'member' } as UserAccount;
    const userACopy = { id: 'u1', displayName: 'Mika Updated', role: 'member' } as UserAccount;
    const categories = ['anime'] as const;

    const { result, rerender } = renderHook(
      ({ currentUser }) => useLibrary({ notify, currentUser, categories: [...categories] }),
      { initialProps: { currentUser: userA } }
    );
    await waitFor(() => {
      expect(getLibrarySpy).toHaveBeenCalledTimes(1);
      expect(getCalendarSpy).toHaveBeenCalledTimes(1);
    });
    const firstRefreshLibrary = result.current.refreshLibrary;
    const firstRefreshSchedule = result.current.refreshSchedule;

    rerender({ currentUser: userACopy });
    expect(result.current.refreshLibrary).toBe(firstRefreshLibrary);
    expect(result.current.refreshSchedule).toBe(firstRefreshSchedule);
    expect(getLibrarySpy).toHaveBeenCalledTimes(1);
    expect(getCalendarSpy).toHaveBeenCalledTimes(1);

    getLibrarySpy.mockRestore();
    getCalendarSpy.mockRestore();
  });
});

describe('isNoAnswer', () => {
  it('tells a silent media server from a title that is gone', () => {
    expect(isNoAnswer(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNoAnswer(new ApiError('Media server is unreachable', 502))).toBe(true);
    expect(isNoAnswer(new ApiError('Not found', 404))).toBe(false);
    expect(isNoAnswer(new ApiError('Not authenticated', 401))).toBe(false);
  });
});
