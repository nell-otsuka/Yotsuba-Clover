import { describe, expect, it } from 'vitest';
import { MediaItem } from '../../types';
import { applyWatchProgress } from '../watchProgress';

const baseMovie: MediaItem = {
  id: 'jf-m1',
  tmdbId: 1,
  category: 'movies',
  format: 'movie',
  title: 'Alien',
  year: '1979',
  rating: 8.1,
  poster: '',
  backdrop: '',
  overview: '',
  genres: [],
  runtimeMin: 117,
  releaseStatus: 'Released',
  studio: 'Fox',
  libraryStatus: 'ready',
  inWatchlist: true,
  resumeMinutes: 12,
  cast: [],
};

const baseSeries: MediaItem = {
  ...baseMovie,
  id: 'jf-s1',
  category: 'anime',
  format: 'anime-series',
  title: 'Madoka Magica',
  runtimeMin: 24,
  resumeMinutes: 5,
  resumeSeason: 1,
  resumeEpisode: 1,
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
      watched: false,
      progressPct: 20,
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
};

describe('applyWatchProgress', () => {
  it('updates movie resumeMinutes when watching or seeking forward', () => {
    expect(
      applyWatchProgress(baseMovie, { positionSec: 45 * 60 + 20, durationSec: 117 * 60 })
    ).toEqual({
      resumeMinutes: 45,
      resumeSeason: undefined,
      resumeEpisode: undefined,
    });
  });

  it('clears movie resumeMinutes once finished', () => {
    expect(
      applyWatchProgress(baseMovie, { positionSec: 110 * 60, durationSec: 117 * 60 })
    ).toEqual({
      resumeMinutes: undefined,
      resumeSeason: undefined,
      resumeEpisode: undefined,
    });
  });

  it('updates episode progressPct and series resume pointers while watching', () => {
    const patch = applyWatchProgress(baseSeries, {
      positionSec: 12 * 60,
      durationSec: 24 * 60,
      seasonNumber: 1,
      episodeNumber: 2,
    });
    expect(patch.resumeMinutes).toBe(12);
    expect(patch.resumeSeason).toBe(1);
    expect(patch.resumeEpisode).toBe(2);
    expect(patch.episodes?.[1]).toMatchObject({ watched: false, progressPct: 50 });
  });

  it('marks finished episode watched and clears resume offer', () => {
    const patch = applyWatchProgress(baseSeries, {
      positionSec: 23 * 60,
      durationSec: 24 * 60,
      seasonNumber: 1,
      episodeNumber: 1,
    });
    expect(patch.resumeMinutes).toBeUndefined();
    expect(patch.resumeSeason).toBeUndefined();
    expect(patch.resumeEpisode).toBeUndefined();
    expect(patch.episodes?.[0]).toMatchObject({ watched: true, progressPct: undefined });
  });
});
