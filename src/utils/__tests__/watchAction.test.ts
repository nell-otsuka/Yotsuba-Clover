import { describe, expect, it } from 'vitest';
import { canWatch, formatTimeLeft, formatWatchLabel, isSeen } from '../watchAction';
import { createDownload, createItem } from './fixtures';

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
    expect(label({ seasonsCount: 2, resumeSeason: 2, resumeEpisode: 3 })).toBe('Watch S2 Episode 3');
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

describe('a missing next episode', () => {
  const stuck = createItem({
    seasonsCount: 2,
    watched: true,
    nextMissing: { season: 2, episode: 7 },
  });

  it('is named, and nothing is offered to play', () => {
    expect(formatWatchLabel(stuck)).toBe('S2 Episode 7 Not Installed');
    expect(canWatch(stuck)).toBe(false);
    const downloads = [createDownload({ season: 2 })];
    expect(formatWatchLabel({ ...stuck, downloads })).toBe('S2 Episode 7 Downloading');
    const halted = [createDownload({ season: 2, isStuck: true })];
    expect(formatWatchLabel({ ...stuck, downloads: halted })).toBe('S2 Episode 7 Stuck');
  });

  it('does not matter while something else goes on', () => {
    expect(canWatch({ ...stuck, resumeEpisode: 3 })).toBe(true);
    expect(canWatch({ ...stuck, rewatch: { seasons: [1] } })).toBe(true);
    expect(canWatch(createItem({ watched: true }))).toBe(false);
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
