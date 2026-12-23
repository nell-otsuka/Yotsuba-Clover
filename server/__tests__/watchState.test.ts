import { describe, expect, it, vi } from 'vitest';
import { JellyfinItemDto } from '../services/jellyfinClient.js';
import {
  latestEpisodeBySeries,
  progressPercent,
  readSavedWatchState,
  seriesWatchState,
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

  it('has nothing to resume when nothing is saved or the title was finished', () => {
    expect(watchStateOf({ Id: 'm', Name: 'Movie' } as JellyfinItemDto)).toEqual({});
    expect(
      watchStateOf({
        Id: 'm',
        Name: 'Movie',
        UserData: { Played: true, PlaybackPositionTicks: 0 },
      } as JellyfinItemDto),
    ).toEqual({});
  });

  it('counts a rewatch of a watched episode as in progress', () => {
    const rewatch = episode('e1', 1, {
      Played: true,
      PlaybackPositionTicks: 12 * MIN,
      LastPlayedDate: '2026-12-02T10:00:00Z',
    });
    expect(seriesWatchState([rewatch])).toEqual({
      resumeMinutes: 12,
      resumeSeason: 1,
      resumeEpisode: 1,
      lastPlayedAt: '2026-12-02T10:00:00Z',
    });
    expect(progressPercent(rewatch)).toBe(50);
  });

  it('resumes a series at the episode played most recently', () => {
    const episodes = [
      episode('e1', 1, { PlaybackPositionTicks: 5 * MIN, LastPlayedDate: '2026-12-01T10:00:00Z' }),
      episode('e2', 2, { Played: true, LastPlayedDate: '2026-12-05T10:00:00Z' }),
      episode('e3', 3, { PlaybackPositionTicks: 9 * MIN, LastPlayedDate: '2026-12-03T10:00:00Z' }),
    ];
    expect(seriesWatchState(episodes)).toMatchObject({ resumeEpisode: 3, resumeMinutes: 9 });
  });

  it('picks the latest episode for each series from the resume list', () => {
    const latest = latestEpisodeBySeries([
      episode('a1', 1, { PlaybackPositionTicks: MIN, LastPlayedDate: '2026-12-01T00:00:00Z' }, 'a'),
      episode('b4', 4, { PlaybackPositionTicks: MIN, LastPlayedDate: '2026-12-02T00:00:00Z' }, 'b'),
      episode('a2', 2, { PlaybackPositionTicks: MIN, LastPlayedDate: '2026-12-03T00:00:00Z' }, 'a'),
    ]);
    expect(latest.get('a')?.Id).toBe('a2');
    expect(latest.get('b')?.Id).toBe('b4');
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
      resumeSeason: 0,
      resumeEpisode: 0,
      lastPlayedAt: undefined,
    });
  });
});
