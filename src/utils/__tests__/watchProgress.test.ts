import { describe, expect, it } from 'vitest';
import type { EpisodeItem, MediaItem } from '../../types';
import { groupForDisplay, listSeen } from '../seasons';
import {
  applyMark,
  applySavedWatchState,
  applyWatchProgress,
  keepEpisodeProgress,
  NO_RESUME_POINT,
  resumePercent,
} from '../watchProgress';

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
      resumeRuntimeMin: 117,
      resumeSeason: undefined,
      resumeEpisode: undefined,
      lastPlayedAt: expect.any(String),
    });
  });

  it('clears movie resumeMinutes once finished while preserving lastPlayedAt', () => {
    expect(applyWatchProgress(baseMovie, { positionSec: 110 * 60, durationSec: 117 * 60 })).toEqual(
      {
        watched: true,
        resumeMinutes: undefined,
        resumeSeason: undefined,
        resumeEpisode: undefined,
        lastPlayedAt: expect.any(String),
      }
    );

    // Below min resume threshold does not stamp lastPlayedAt
    expect(applyWatchProgress(baseMovie, { positionSec: 10, durationSec: 117 * 60 })).toEqual({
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

  it('marks a finished episode watched and goes on with the next one', () => {
    const patch = applyWatchProgress(baseSeries, {
      positionSec: 23 * 60,
      durationSec: 24 * 60,
      seasonNumber: 1,
      episodeNumber: 1,
    });
    expect(patch.resumeMinutes).toBeUndefined();
    expect(patch.resumeSeason).toBe(1);
    expect(patch.resumeEpisode).toBe(2);
    expect(patch.lastPlayedAt).toEqual(expect.any(String));
    expect(patch.episodes?.[0]).toMatchObject({ watched: true, progressPct: undefined });
  });

  it('counts the title as seen only once its last episode is finished', () => {
    const finish = (item: MediaItem, episodeNumber: number) =>
      applyWatchProgress(item, {
        positionSec: 24 * 60,
        durationSec: 24 * 60,
        seasonNumber: 1,
        episodeNumber,
      });
    const first = finish(baseSeries, 1);
    expect(first.watched).toBeUndefined();
    expect(finish({ ...baseSeries, ...first }, 2).watched).toBe(true);
  });

  it('keeps a watched movie watched when it is opened again', () => {
    const update = { positionSec: 40 * 60, durationSec: 120 * 60 };
    const patch = applyWatchProgress({ ...baseMovie, watched: true }, update);
    expect(patch.resumeMinutes).toBeUndefined();
    expect(patch).not.toHaveProperty('watched', false);
    const finished = applyWatchProgress(baseMovie, { ...update, positionSec: 119 * 60 });
    expect(finished).toMatchObject({ watched: true, resumeMinutes: undefined });
  });

  it('keeps a watched episode watched when it is opened again', () => {
    const watched = {
      ...baseSeries,
      episodes: baseSeries.episodes!.map((ep) => ({ ...ep, watched: true })),
    };
    const patch = applyWatchProgress(watched, {
      positionSec: 600,
      durationSec: 1440,
      seasonNumber: 1,
      episodeNumber: 1,
    });
    expect(patch.episodes?.[0]).toMatchObject({ watched: true, progressPct: undefined });
    expect(patch.resumeMinutes).toBeUndefined();
  });

  it('leaves the resume point alone when a watched episode is opened mid-series', () => {
    const [first, second] = baseSeries.episodes!;
    const midSeries = {
      ...baseSeries,
      resumeEpisode: 2,
      episodes: [
        { ...first, watched: true, progressPct: undefined },
        { ...second, progressPct: 30 },
      ],
    };
    const update = { positionSec: 600, durationSec: 1440, seasonNumber: 1, episodeNumber: 1 };
    const patch = applyWatchProgress(midSeries, update);
    expect(patch.episodes?.[0]).toMatchObject({ watched: true, progressPct: undefined });
    expect(patch).not.toHaveProperty('resumeEpisode');

    const movedBack = applyWatchProgress({ ...midSeries, resumeEpisode: 1 }, update);
    expect(movedBack).toHaveProperty('resumeEpisode', undefined);
  });

  it('uses custom Jellyfin watch thresholds instead of hardcoded defaults', () => {
    // Custom maxResumePct of 80 finishes earlier than 90
    const earlyFinish = applyWatchProgress(
      baseSeries,
      { positionSec: 20 * 60, durationSec: 24 * 60, seasonNumber: 1, episodeNumber: 1 },
      { minResumePct: 5, maxResumePct: 80, minResumeDurationSeconds: 300 }
    );
    expect(earlyFinish.episodes?.[0]).toMatchObject({ watched: true, progressPct: undefined });
    expect(earlyFinish.resumeEpisode).toBe(2);

    // Custom maxResumePct of 95 keeps episode in progress at 92%
    const highThreshold = applyWatchProgress(
      baseSeries,
      { positionSec: 22 * 60, durationSec: 24 * 60, seasonNumber: 1, episodeNumber: 2 },
      { minResumePct: 5, maxResumePct: 95, minResumeDurationSeconds: 300 }
    );
    expect(highThreshold.episodes?.[1]).toMatchObject({ watched: false, progressPct: 92 });
    expect(highThreshold.resumeEpisode).toBe(2);

    // Position below minResumePct clears resume state
    const belowPct = applyWatchProgress(
      baseSeries,
      { positionSec: 30, durationSec: 24 * 60, seasonNumber: 1, episodeNumber: 1 },
      { minResumePct: 5, maxResumePct: 90, minResumeDurationSeconds: 300 }
    );
    expect(belowPct.episodes?.[0]).toMatchObject({ watched: false, progressPct: undefined });
    expect(belowPct.resumeEpisode).toBeUndefined();

    // Lower minResumePct allows resuming at 30s (2.1%)
    const lowMinPct = applyWatchProgress(
      baseSeries,
      { positionSec: 30, durationSec: 24 * 60, seasonNumber: 1, episodeNumber: 1 },
      { minResumePct: 2, maxResumePct: 90, minResumeDurationSeconds: 300 }
    );
    expect(lowMinPct.episodes?.[0]).toMatchObject({ watched: false, progressPct: 2 });
    expect(lowMinPct.resumeEpisode).toBe(1);

    // Duration shorter than minResumeDurationSeconds clears resume unless finished
    const shortPartial = applyWatchProgress(
      baseMovie,
      { positionSec: 60, durationSec: 180 },
      { minResumePct: 5, maxResumePct: 90, minResumeDurationSeconds: 300 }
    );
    expect(shortPartial.resumeMinutes).toBeUndefined();

    // Same short video becomes resumable when minResumeDurationSeconds is lowered
    const shortAllowed = applyWatchProgress(
      baseMovie,
      { positionSec: 60, durationSec: 180 },
      { minResumePct: 5, maxResumePct: 90, minResumeDurationSeconds: 120 }
    );
    expect(shortAllowed.resumeMinutes).toBe(1);
  });

  it('preserves Season 0 specials separately from Season 1', () => {
    const seriesWithSpecial: MediaItem = {
      ...baseSeries,
      resumeSeason: 0,
      resumeEpisode: 1,
      episodes: [
        {
          number: 1,
          season: 0,
          title: 'OVA 1',
          overview: '',
          durationMin: 24,
          airDate: '',
          still: '',
          downloaded: true,
          watched: false,
          progressPct: 10,
        },
        ...baseSeries.episodes!,
      ],
    };

    const patch = applyWatchProgress(seriesWithSpecial, {
      positionSec: 12 * 60,
      durationSec: 24 * 60,
      seasonNumber: 0,
      episodeNumber: 1,
    });
    expect(patch.resumeSeason).toBe(0);
    expect(patch.resumeEpisode).toBe(1);
    expect(patch.episodes?.[0]).toMatchObject({ season: 0, number: 1, progressPct: 50 });
    expect(patch.episodes?.[1]).toMatchObject({ season: 1, number: 1, progressPct: 20 });

    const finishedSpecial = applyWatchProgress(seriesWithSpecial, {
      positionSec: 23 * 60,
      durationSec: 24 * 60,
      seasonNumber: 0,
      episodeNumber: 1,
    });
    expect(finishedSpecial.resumeSeason).toBeUndefined();
    expect(finishedSpecial.episodes?.[0]).toMatchObject({
      season: 0,
      watched: true,
      progressPct: undefined,
    });
    expect(finishedSpecial.episodes?.[1]).toMatchObject({
      season: 1,
      watched: false,
      progressPct: 20,
    });

    const kept = keepEpisodeProgress(
      [
        { ...seriesWithSpecial.episodes![0], watched: false, progressPct: undefined },
        { ...seriesWithSpecial.episodes![1], watched: false, progressPct: undefined },
      ],
      patch.episodes
    );
    expect(kept?.[0]).toMatchObject({ season: 0, progressPct: 50 });
    expect(kept?.[1]).toMatchObject({ season: 1, progressPct: 20 });

    const upgraded = keepEpisodeProgress(
      [{ ...seriesWithSpecial.episodes![0], season: 0, number: 43, place: 2, watched: false, progressPct: undefined }],
      [{ ...seriesWithSpecial.episodes![0], season: undefined, number: 2, place: 2, unlisted: true, watched: true, progressPct: 40 }]
    );
    expect(upgraded?.[0]).toMatchObject({ season: 0, number: 43, place: 2, watched: true, progressPct: 40 });
  });
});

/** The server is tested with the same cases in `server/__tests__/watchState.test.ts`. */
describe('the same answer as the server', () => {
  const ep = (season: number, number: number, patch: Partial<EpisodeItem> = {}): EpisodeItem => ({
    ...baseSeries.episodes![1],
    season,
    number,
    ...patch,
  });
  const seen = { watched: true };
  const recap = (patch: Partial<EpisodeItem> = {}) =>
    ep(0, 1, { specialKind: 'recap', displaySeason: 1, afterEpisode: 5, ...patch });
  const play = (patch: Partial<MediaItem>, season: number, number: number, percent = 100) => {
    const item = { ...baseSeries, ...NO_RESUME_POINT, ...patch };
    const update = { positionSec: percent * 14.4, durationSec: 1440 };
    return {
      ...item,
      ...applyWatchProgress(item, { ...update, seasonNumber: season, episodeNumber: number }),
    };
  };

  it('goes on after a recap inside a season, never at it', () => {
    const episodes = [ep(1, 5), recap(), ep(1, 6)];
    expect(play({ episodes }, 1, 5)).toMatchObject({ resumeSeason: 1, resumeEpisode: 6 });
    const atRecap = { episodes: [ep(1, 5, seen), recap(), ep(1, 6)], resumeSeason: 0, resumeEpisode: 1 };
    expect(play(atRecap, 0, 1)).toMatchObject({ resumeSeason: 1, resumeEpisode: 6 });
    expect(play(atRecap, 0, 1, 1)).toMatchObject({ resumeSeason: 1, resumeEpisode: 6 });
  });

  it('counts a series as seen without its recap', () => {
    expect(play({ episodes: [ep(1, 5), recap()] }, 1, 5).watched).toBe(true);
    const shown = groupForDisplay({ episodes: [ep(1, 5), recap(seen)] });
    expect(listSeen(shown)).toEqual({ seasons: [], isAll: false });
  });

  it('goes on in the seasons that are watched again, over gaps', () => {
    const rewatch = { seasons: [1, 3] };
    const episodes = [ep(1, 1), ep(1, 3), ep(2, 1), ep(3, 1)];
    expect(play({ rewatch, episodes }, 1, 1)).toMatchObject({ resumeSeason: 1, resumeEpisode: 3 });
    expect(play({ rewatch, episodes }, 1, 3)).toMatchObject({ resumeSeason: 3, resumeEpisode: 1, rewatch });
  });

  it('goes on in another season next to a rewatch', () => {
    const rewatch = { seasons: [1] };
    const episodes = [ep(1, 1, seen), ep(1, 2), ep(2, 1), ep(2, 2)];
    expect(play({ rewatch, episodes }, 2, 1)).toMatchObject({ resumeSeason: 2, resumeEpisode: 2 });
    // Nothing is left there, so the rewatch is next
    expect(play({ rewatch, episodes }, 2, 2)).toMatchObject({ resumeSeason: 1, resumeEpisode: 2 });
  });

  it('ends a rewatch with its last episode', () => {
    const rewatch = { seasons: [1] };
    const episodes = [ep(1, 1, seen), ep(1, 2), ep(2, 1, seen)];
    const done = play({ rewatch, episodes }, 1, 2);
    expect(done.rewatch).toBeUndefined();
    expect(done).toMatchObject({ watched: true, resumeEpisode: undefined });
    const update = { positionSec: 119 * 60, durationSec: 120 * 60 };
    const movie = { ...baseMovie, rewatch, ...applyWatchProgress({ ...baseMovie, rewatch }, update) };
    expect(movie.rewatch).toBeUndefined();
  });

  it('has no next episode and is never seen with specials only', () => {
    const episodes = [ep(0, 1), ep(0, 2)];
    expect(play({ episodes }, 0, 1, 50)).toMatchObject({ resumeSeason: 0, resumeEpisode: 1 });
    const started = { episodes, resumeSeason: 0, resumeEpisode: 1, resumeMinutes: 12 };
    for (const percent of [1, 100]) {
      const state = play(started, 0, 1, percent);
      expect(state.resumeEpisode).toBeUndefined();
      expect(state.watched).toBeUndefined();
    }
  });

  it('marks the specials when a title has nothing else', () => {
    const marks = applyMark({ ...baseSeries, episodes: [ep(0, 1), ep(0, 2)] }, { watched: true });
    expect(marks.episodes?.map((e) => e.watched)).toEqual([true, true]);
  });
});

describe('applySavedWatchState', () => {
  it('replaces the local guess with what Jellyfin saved', () => {
    const series = {
      ...baseSeries,
      resumeMinutes: 3,
      resumeSeason: 1,
      resumeEpisode: 1,
      episodes: baseSeries.episodes!.map((ep, i) => ({ ...ep, jellyfinEpisodeId: `e${i + 1}` })),
    };
    const patch = applySavedWatchState(series, {
      id: series.id,
      resumeMinutes: 7,
      resumeSeason: 1,
      resumeEpisode: 2,
      lastPlayedAt: '2026-12-04T00:00:00Z',
      episodes: [
        { jellyfinEpisodeId: 'e1', watched: true },
        { jellyfinEpisodeId: 'e2', watched: false, progressPct: 30 },
      ],
    });
    expect(patch).toMatchObject({ resumeMinutes: 7, resumeEpisode: 2 });
    expect(patch.episodes?.[0]).toMatchObject({ watched: true, progressPct: undefined });
    expect(patch.episodes?.[1]).toMatchObject({ watched: false, progressPct: 30 });
  });

  it('keeps Season 0 progress separate from Season 1', () => {
    const seriesWithSpecial = {
      ...baseSeries,
      episodes: [
        {
          number: 1,
          season: 0,
          title: 'Special 1',
          overview: '',
          durationMin: 24,
          airDate: '',
          still: '',
          downloaded: true,
          watched: false,
        },
        ...baseSeries.episodes!,
      ],
    };
    const patch = applyWatchProgress(seriesWithSpecial, {
      positionSec: 12 * 60,
      durationSec: 24 * 60,
      seasonNumber: 0,
      episodeNumber: 1,
    });
    expect(patch.resumeSeason).toBe(0);
    expect(patch.resumeEpisode).toBe(1);
    expect(patch.episodes?.[0]).toMatchObject({ season: 0, progressPct: 50 });
    expect(patch.episodes?.[1]).toMatchObject({ season: 1, progressPct: 20 });
  });

  it('clears the resume point when Jellyfin has none', () => {
    const patch = applySavedWatchState({ ...baseMovie, resumeMinutes: 40 }, { id: baseMovie.id });
    expect(patch.resumeMinutes).toBeUndefined();
  });
});

describe('applyMark', () => {
  const marks = (patch: Partial<MediaItem>) => patch.episodes?.map((ep) => ep.watched);

  it('marks one episode, a season or the whole title', () => {
    const one = applyMark(baseSeries, { watched: true, episodes: [{ season: 1, number: 2 }] });
    expect(marks(one)).toEqual([false, true]);
    expect(one.watched).toBeFalsy();
    expect(marks(applyMark(baseSeries, { watched: true, season: 2 }))).toEqual([false, false]);
    const all = applyMark(baseSeries, { watched: true });
    expect(marks(all)).toEqual([true, true]);
    expect(all.watched).toBe(true);
    expect(all.episodes?.[0].progressPct).toBeUndefined();
  });

  it('leaves out specials and what is not installed', () => {
    const [first, second] = baseSeries.episodes!;
    const show = {
      ...baseSeries,
      episodes: [
        { ...first, season: 0 },
        { ...second, downloaded: false },
        { ...second, number: 3 },
      ],
    };
    expect(marks(applyMark(show, { watched: true }))).toEqual([false, false, true]);
  });

  it('forgets where a movie stopped', () => {
    const patch = applyMark(baseMovie, { watched: true });
    expect({ ...baseMovie, ...patch }).toMatchObject({ watched: true, resumeMinutes: undefined });
  });
});

describe('resumePercent', () => {
  it('uses the length of what is resumed, never the usual length of a series', () => {
    expect(resumePercent({ ...baseSeries, resumeMinutes: 12, resumeRuntimeMin: 48 })).toBe(25);
    expect(resumePercent({ ...baseSeries, resumeMinutes: 12, resumeRuntimeMin: undefined })).toBe(
      0
    );
    expect(resumePercent({ ...baseMovie, resumeMinutes: baseMovie.runtimeMin / 2 })).toBe(50);
  });
});
