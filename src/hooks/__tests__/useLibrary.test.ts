import { describe, expect, it } from 'vitest';
import { MediaItem } from '../../types';
import { mergeRefreshedItem } from '../useLibrary';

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
});
