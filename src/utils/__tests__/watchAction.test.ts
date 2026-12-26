import { describe, expect, it } from 'vitest';
import { findEpisodeToPick, formatTimeLeft, formatWatchLabel, isSeen } from '../watchAction';
import { createItem } from './fixtures';

describe('formatWatchLabel', () => {
  const label = (patch: Parameters<typeof createItem>[0]) => formatWatchLabel(createItem(patch));

  it('says Rewatch once everything installed was seen', () => {
    expect(label({ watched: true })).toBe('Rewatch');
    expect(label({ watched: false })).toBe('Watch Now');
  });

  it('goes on where the title was left, also when it was seen before', () => {
    expect(label({ resumeEpisode: 3, resumeMinutes: 14 })).toBe('Resume Episode 3');
    expect(label({ resumeEpisode: 3 })).toBe('Watch Episode 3');
    expect(label({ format: 'movie', watched: true, resumeMinutes: 14 })).toBe('Resume');
  });

  it('names the season when there is more than one', () => {
    expect(label({ seasonsCount: 2, resumeSeason: 2, resumeEpisode: 3 })).toBe('Watch S2 E3');
    expect(label({ resumeSeason: 0, resumeEpisode: 1, resumeMinutes: 5 })).toBe('Resume Special 1');
  });

  it('does not offer a rewatch while one is running', () => {
    const item = createItem({
      watched: true,
      rewatch: { seasons: [1], startedAt: '2026-12-01T00:00:00Z' } as never,
    });
    expect(isSeen(item)).toBe(false);
  });
});

describe('findEpisodeToPick', () => {
  const nextMissing = { season: 2, episode: 7 };
  const canPick = () => true;

  it('goes on with the episode to get, only for who can and when nothing is left to watch', () => {
    const item = createItem({ watched: true, nextMissing });
    expect(findEpisodeToPick(item, { canPick })).toEqual(nextMissing);
    expect(findEpisodeToPick(item, { canPick: () => false })).toBeUndefined();
    expect(findEpisodeToPick({ ...item, resumeEpisode: 3 }, { canPick })).toBeUndefined();
  });
});

describe('formatTimeLeft', () => {
  it('counts down and never says nothing is left', () => {
    expect(formatTimeLeft(createItem({ resumeMinutes: 12, resumeRuntimeMin: 24 }))).toBe(
      '12m left'
    );
    expect(formatTimeLeft(createItem({ resumeMinutes: 24, resumeRuntimeMin: 24 }))).toBe('1m left');
    expect(formatTimeLeft(createItem({ resumeMinutes: 12, resumeRuntimeMin: undefined }))).toBe('');
  });
});
