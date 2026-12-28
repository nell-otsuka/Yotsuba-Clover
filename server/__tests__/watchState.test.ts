import { afterEach, describe, expect, it, vi } from 'vitest';
import { JellyfinItemDto } from '../services/jellyfinClient.js';
import {
  progressPercent,
  readSavedWatchState,
  seriesWatchState,
  titleWatchState,
  watchStateOf,
} from '../services/watchState.js';

const MIN = 600_000_000;

function episode(
  id: string,
  number: number,
  userData: JellyfinItemDto['UserData'],
  seriesId = 'show',
): JellyfinItemDto {
  return {
    Id: id,
    Name: `Episode ${number}`,
    Type: 'Episode',
    SeriesId: seriesId,
    ParentIndexNumber: 1,
    IndexNumber: number,
    RunTimeTicks: 24 * MIN,
    UserData: userData,
  } as JellyfinItemDto;
}

describe('watch state', () => {
  it('resumes a movie with a saved position', () => {
    const movie = {
      Id: 'm',
      Name: 'Movie',
      UserData: { PlaybackPositionTicks: 42 * MIN, LastPlayedDate: '2026-12-01T10:00:00Z' },
    } as JellyfinItemDto;
    expect(watchStateOf(movie)).toEqual({
      resumeMinutes: 42,
      lastPlayedAt: '2026-12-01T10:00:00Z',
    });
  });

  it('preserves lastPlayedAt on finished titles while clearing resume pointers', () => {
    expect(watchStateOf({ Id: 'm', Name: 'Movie' } as JellyfinItemDto)).toEqual({});
    expect(
      watchStateOf({
        Id: 'm',
        Name: 'Movie',
        UserData: { Played: true, PlaybackPositionTicks: 0 },
      } as JellyfinItemDto),
    ).toEqual({ watched: true });
    expect(
      watchStateOf({
        Id: 'm',
        Name: 'Movie',
        UserData: {
          Played: true,
          PlaybackPositionTicks: 0,
          LastPlayedDate: '2026-12-10T12:00:00Z',
        },
      } as JellyfinItemDto),
    ).toEqual({ watched: true, lastPlayedAt: '2026-12-10T12:00:00Z' });

    const finishedSeries = [
      episode('e1', 1, { Played: true, LastPlayedDate: '2026-12-01T10:00:00Z' }),
      episode('e2', 2, { Played: true, LastPlayedDate: '2026-12-08T15:30:00Z' }),
    ];
    expect(seriesWatchState(finishedSeries)).toEqual({
      lastPlayedAt: '2026-12-08T15:30:00Z',
    });

    const seriesFallback = {
      Id: 's',
      Name: 'Show',
      Type: 'Series',
      UserData: { LastPlayedDate: '2026-12-09T09:00:00Z' },
    } as JellyfinItemDto;
    expect(seriesWatchState(finishedSeries, undefined, seriesFallback)).toEqual({
      lastPlayedAt: '2026-12-09T09:00:00Z',
    });
  });

  it('applies watchThresholds consistently and caps progressPercent at 99', async () => {
    const thresholds = { minResumePct: 5, maxResumePct: 90, minResumeDurationSeconds: 300 };
    const early = episode('e-early', 1, {
      PlaybackPositionTicks: 1 * MIN,
      LastPlayedDate: '2026-12-02T10:00:00Z',
    });
    expect(progressPercent(early, thresholds)).toBeUndefined();
    expect(watchStateOf(early, true, thresholds)).toEqual({
      lastPlayedAt: '2026-12-02T10:00:00Z',
    });

    const late = episode('e-late', 2, {
      PlaybackPositionTicks: 22 * MIN,
      LastPlayedDate: '2026-12-03T10:00:00Z',
    });
    expect(progressPercent(late, thresholds)).toBeUndefined();
    expect(watchStateOf(late, true, thresholds)).toEqual({
      lastPlayedAt: '2026-12-03T10:00:00Z',
    });

    const highMax = { minResumePct: 5, maxResumePct: 100, minResumeDurationSeconds: 300 };
    const nearEnd = episode('e-96', 3, {
      PlaybackPositionTicks: 23 * MIN,
      LastPlayedDate: '2026-12-04T10:00:00Z',
    });
    expect(progressPercent(nearEnd, highMax)).toBe(96);
    const almostDone = episode('e-99', 4, {
      PlaybackPositionTicks: Math.round(23.95 * MIN),
      LastPlayedDate: '2026-12-04T11:00:00Z',
    });
    expect(progressPercent(almostDone, highMax)).toBe(99);

    const shortEp = {
      ...episode('e-short', 5, { PlaybackPositionTicks: 2 * MIN }),
      RunTimeTicks: 4 * MIN,
    };
    expect(progressPercent(shortEp, thresholds)).toBeUndefined();

    const jellyfin = {
      getItem: vi.fn(async () => late),
      getSeriesEpisodes: vi.fn(async () => [early, late, nearEnd]),
    };
    const saved = await readSavedWatchState(jellyfin, 'u', 't', 'e-late', { thresholds });
    expect(saved.resumeEpisode).toBeUndefined();
    expect(saved.lastPlayedAt).toBe('2026-12-04T10:00:00Z');
  });

  it('keeps a watched title watched when it is opened again', () => {
    const watched = episode('e1', 1, {
      Played: true,
      PlaybackPositionTicks: 12 * MIN,
      LastPlayedDate: '2026-12-02T10:00:00Z',
    });
    const lastPlayed = { lastPlayedAt: '2026-12-02T10:00:00Z' };
    expect(seriesWatchState([watched])).toEqual(lastPlayed);
    expect(watchStateOf(watched)).toEqual({ ...lastPlayed, watched: true });
    expect(progressPercent(watched)).toBeUndefined();
  });

  it('does not move the resume point back to a watched episode mid-series', () => {
    const peek = episode('e1', 1, {
      Played: true,
      PlaybackPositionTicks: 12 * MIN,
      LastPlayedDate: '2026-12-09T10:00:00Z',
    });
    const started = episode('e2', 2, {
      PlaybackPositionTicks: 6 * MIN,
      LastPlayedDate: '2026-12-02T10:00:00Z',
    });
    expect(seriesWatchState([peek, started])).toMatchObject({ resumeEpisode: 2 });
    expect(seriesWatchState([peek, episode('e2', 2, {})])).toEqual({
      resumeSeason: 1,
      resumeEpisode: 2,
      lastPlayedAt: '2026-12-09T10:00:00Z',
    });
  });

  it('resumes a series at the episode played most recently', () => {
    const episodes = [
      episode('e1', 1, { PlaybackPositionTicks: 5 * MIN, LastPlayedDate: '2026-12-01T10:00:00Z' }),
      episode('e2', 2, { Played: true, LastPlayedDate: '2026-12-05T10:00:00Z' }),
      episode('e3', 3, { PlaybackPositionTicks: 9 * MIN, LastPlayedDate: '2026-12-03T10:00:00Z' }),
    ];
    expect(seriesWatchState(episodes)).toMatchObject({ resumeEpisode: 3, resumeMinutes: 9 });
  });

  it('goes on with the next episode, also in a season that arrived later', () => {
    const finished = { Played: true, LastPlayedDate: '2026-12-05T10:00:00Z' };
    const inSeason = (season: number, ep: JellyfinItemDto) => ({ ...ep, ParentIndexNumber: season });
    const last = episode('e2', 2, finished);
    const upNext = (rest: JellyfinItemDto[]) =>
      seriesWatchState([episode('e1', 1, { Played: true }), last, ...rest]);

    expect(upNext([episode('e3', 3, {})])).toEqual({
      resumeSeason: 1,
      resumeEpisode: 3,
      lastPlayedAt: finished.LastPlayedDate,
    });
    expect(upNext([inSeason(2, episode('n1', 1, {}))])).toMatchObject({ resumeSeason: 2 });
    // Missing episodes or seasons are never skipped silently
    expect(upNext([episode('e4', 4, {})])).toEqual({ lastPlayedAt: finished.LastPlayedDate });
    expect(upNext([inSeason(3, episode('n1', 1, {}))]).resumeEpisode).toBeUndefined();
    // A file with several episodes covers them all
    expect(
      seriesWatchState([{ ...last, IndexNumberEnd: 3 }, episode('e4', 4, {})]).resumeEpisode,
    ).toBe(4);
    // Specials are left out
    expect(upNext([inSeason(0, episode('s1', 1, {}))]).resumeEpisode).toBeUndefined();
  });

  it('counts what was seen without being installed, and knows what to get next', () => {
    const series = { Id: 's', Type: 'Series' } as JellyfinItemDto;
    const e1 = episode('e1', 1, { Played: true, LastPlayedDate: '2020-01-01T00:00:00Z' });
    const e4 = episode('e4', 4, {});
    const missing = (number: number, seenAt?: string, airDate = '2021-01-01') =>
      ({ season: 1, number, airDate, seenAt });
    const at = '2021-05-01T00:00:00Z';
    const state = (episodes: JellyfinItemDto[], rest: ReturnType<typeof missing>[]) =>
      titleWatchState(series, episodes, undefined, undefined, rest);

    // The gap was seen, so it is none
    expect(state([e1, e4], [missing(2, at), missing(3, at)])).toMatchObject({
      resumeEpisode: 4,
      lastPlayedAt: at,
    });
    expect(state([e1, e4], [missing(2, at), missing(3)]).resumeEpisode).toBeUndefined();
    // Half of the season is left
    const half = [missing(2, at), missing(3)];
    expect(state([e1], half)).toMatchObject({
      watched: true,
      nextMissing: { season: 1, episode: 3 },
    });
    expect(state([e1], [missing(2, undefined, '2999-01-01')]).nextMissing).toBeUndefined();
    // Also when the season before it was watched last
    const recent = { ...e1, UserData: { ...e1.UserData, LastPlayedDate: '2026-01-01T00:00:00Z' } };
    const second = [missing(1, at), missing(2)].map((ep) => ({ ...ep, season: 2 }));
    expect(state([recent], second).nextMissing).toEqual({ season: 2, episode: 2 });
    // A season nobody started is no reason to get it
    expect(state([e1], [{ ...missing(1), season: 2 }]).nextMissing).toBeUndefined();
    // A later season that is installed is no reason to skip the rest of this one
    const later = { ...episode('n1', 1, {}), ParentIndexNumber: 2 };
    const skipped = state([e1, later], [missing(2)]);
    expect(skipped).toMatchObject({ nextMissing: { season: 1, episode: 2 } });
    expect(skipped.resumeEpisode).toBeUndefined();
    // A rewatch does not know what was seen before
    const view = { seasons: [1], sortedAt: at };
    expect(titleWatchState(series, [e4], undefined, view, [missing(3, at)])).toMatchObject({
      resumeEpisode: 4,
    });
  });

  it('knows when every regular episode was seen, specials aside', () => {
    const series = { Id: 's', Type: 'Series' } as JellyfinItemDto;
    const seen = episode('e1', 1, { Played: true });
    const special = { ...episode('s1', 1, {}), ParentIndexNumber: 0 };
    expect(titleWatchState(series, [seen, special]).watched).toBe(true);
    expect(titleWatchState(series, [seen, episode('e2', 2, {})]).watched).toBeUndefined();
    expect(titleWatchState(series, []).watched).toBeUndefined();
  });

  it('prefers the next episode over an older one that was never finished', () => {
    const abandoned = episode('e1', 1, {
      PlaybackPositionTicks: 5 * MIN,
      LastPlayedDate: '2026-12-01T10:00:00Z',
    });
    const finished = episode('e2', 2, { Played: true, LastPlayedDate: '2026-12-05T10:00:00Z' });
    expect(seriesWatchState([abandoned, finished, episode('e3', 3, {})])).toMatchObject({
      resumeEpisode: 3,
    });
    expect(seriesWatchState([abandoned, finished])).toMatchObject({
      resumeEpisode: 1,
      resumeMinutes: 5,
    });
  });

  it('reads back the saved state of the series an episode belongs to', async () => {
    const episodes = [
      episode('e1', 1, { Played: true }),
      episode('e2', 2, { PlaybackPositionTicks: 6 * MIN, LastPlayedDate: '2026-12-04T00:00:00Z' }),
    ];
    const jellyfin = {
      getItem: vi.fn(async () => episodes[1]),
      getSeriesEpisodes: vi.fn(async () => episodes),
    };
    const saved = await readSavedWatchState(jellyfin, 'u', 't', 'e2');
    expect(jellyfin.getSeriesEpisodes).toHaveBeenCalledWith('u', 't', 'show');
    expect(saved).toEqual({
      id: 'jf-show',
      resumeMinutes: 6,
      resumeRuntimeMin: 24,
      resumeSeason: 1,
      resumeEpisode: 2,
      lastPlayedAt: '2026-12-04T00:00:00Z',
      episodes: [
        { jellyfinEpisodeId: 'e1', watched: true, progressPct: undefined },
        { jellyfinEpisodeId: 'e2', watched: false, progressPct: 25 },
      ],
    });
  });

  it('preserves Season 0 Specials and Episode 0 instead of collapsing them to 1', () => {
    const special = {
      ...episode('sp0', 0, { PlaybackPositionTicks: 5 * MIN }),
      ParentIndexNumber: 0,
      IndexNumber: 0,
    };
    expect(watchStateOf(special, true)).toEqual({
      resumeMinutes: 5,
      resumeRuntimeMin: 24,
      resumeSeason: 0,
      resumeEpisode: 0,
      lastPlayedAt: undefined,
    });
  });
});

/** The app is tested with the same cases in `src/utils/__tests__/watchProgress.test.ts`. */
describe('the same answer as the app', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  const series = { Id: 's', Type: 'Series' } as JellyfinItemDto;
  const ep = (season: number, number: number, day?: number): JellyfinItemDto => ({
    ...episode(
      `s${season}e${number}`,
      number,
      day ? { Played: true, LastPlayedDate: `2026-12-0${day}T10:00:00Z` } : {}
    ),
    ParentIndexNumber: season,
  });
  const view = (...seasons: number[]) => ({ seasons, sortedAt: '2026-12-01T00:00:00Z' });

  it('goes on after a recap inside a season, never at it', () => {
    const next = { resumeSeason: 1, resumeEpisode: 6 };
    expect(titleWatchState(series, [ep(1, 5, 1), ep(0, 1), ep(1, 6)])).toMatchObject(next);
    expect(titleWatchState(series, [ep(1, 5, 1), ep(0, 1, 2), ep(1, 6)])).toMatchObject(next);
  });

  it('counts a series as seen without its recap', () => {
    expect(titleWatchState(series, [ep(1, 5, 1), ep(0, 1)]).watched).toBe(true);
    expect(titleWatchState(series, [ep(1, 5), ep(0, 1, 1)]).watched).toBeUndefined();
  });

  it('goes on in the seasons that are watched again, over gaps', () => {
    const state = (...episodes: JellyfinItemDto[]) =>
      titleWatchState(series, episodes, undefined, view(1, 3));
    expect(state(ep(1, 1, 1), ep(1, 3), ep(2, 1), ep(3, 1))).toMatchObject({
      resumeSeason: 1,
      resumeEpisode: 3,
    });
    expect(state(ep(1, 1, 1), ep(1, 3, 2), ep(2, 1), ep(3, 1))).toMatchObject({
      resumeSeason: 3,
      resumeEpisode: 1,
    });
  });

  it('goes on in another season next to a rewatch', () => {
    const state = (...episodes: JellyfinItemDto[]) =>
      titleWatchState(series, episodes, undefined, view(1));
    expect(state(ep(1, 1, 1), ep(1, 2), ep(2, 1, 2), ep(2, 2))).toMatchObject({
      resumeSeason: 2,
      resumeEpisode: 2,
    });
    expect(state(ep(1, 1, 1), ep(1, 2), ep(2, 1), ep(2, 2, 2))).toMatchObject({
      resumeSeason: 1,
      resumeEpisode: 2,
    });
  });

  it('has no next episode and is never seen with specials only', () => {
    const started = { ...ep(0, 1), UserData: { PlaybackPositionTicks: 12 * MIN } };
    expect(titleWatchState(series, [started, ep(0, 2)])).toMatchObject({
      resumeSeason: 0,
      resumeEpisode: 1,
    });
    for (const episodes of [[ep(0, 1), ep(0, 2)], [ep(0, 1, 1), ep(0, 2)]]) {
      const state = titleWatchState(series, episodes);
      expect(state.resumeEpisode).toBeUndefined();
      expect(state.watched).toBeUndefined();
    }
  });

  it.each([
    ['Pacific/Auckland', '2026-12-04T20:00:00Z', true],
    ['America/Los_Angeles', '2026-12-05T03:00:00Z', false],
  ])('counts an episode as out by the day it is here, in %s', (zone, now, isOut) => {
    vi.stubEnv('TZ', zone);
    vi.useFakeTimers({ now: new Date(now) });
    const missing = [{ season: 1, number: 2, airDate: '2026-12-05' }];
    const { nextMissing } = titleWatchState(series, [ep(1, 1, 1)], undefined, undefined, missing);
    expect(Boolean(nextMissing)).toBe(isOut);
  });
});
