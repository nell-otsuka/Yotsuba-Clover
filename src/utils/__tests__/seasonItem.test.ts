import { describe, expect, it } from 'vitest';
import { toSeasonItem } from '../seasonItem';
import { groupEpisodesBySeason, hasSeasonPages } from '../seasons';
import { canWatch, formatWatchLabel, isSeen } from '../watchAction';
import { createDownload, createItem } from './fixtures';

const TODAY = '2026-06-01';

/** One letter for each episode: seen and installed, left, missing, or not out yet. */
const season = (number: number, states: string) =>
  [...states].map((state, i) => ({
    season: number,
    number: i + 1,
    title: '',
    overview: '',
    durationMin: 24,
    airDate: state === 'u' ? '2026-09-01' : `202${number}-01-0${i + 1}`,
    still: '',
    downloaded: state === 's' || state === 'l',
    watched: state === 's',
    sizeGB: state === 's' || state === 'l' ? 1 : undefined,
  }));

function view(states: Record<number, string>, wanted: number, patch = {}) {
  const episodes = Object.entries(states).flatMap(([n, s]) => season(Number(n), s));
  const item = createItem({ seasonsCount: 2, episodes, ...patch });
  const group = groupEpisodesBySeason(episodes, TODAY).find((g) => g.seasonNum === wanted)!;
  return toSeasonItem(item, group, TODAY);
}

describe('toSeasonItem', () => {
  it('goes on where the season was left, whatever the other seasons do', () => {
    const patch = { resumeSeason: 2, resumeEpisode: 1, resumeMinutes: 5 };
    expect(formatWatchLabel(view({ 1: 'ssl', 2: 'lll' }, 1, patch))).toBe('Watch Episode 3');
    expect(formatWatchLabel(view({ 1: 'ssl', 2: 'lll' }, 2, patch))).toBe('Resume S2 Episode 1');
  });

  it('names the missing episode instead of skipping it', () => {
    const half = view({ 1: 'sssl', 2: 'ssml' }, 2);
    expect(formatWatchLabel(half)).toBe('S2 Episode 3 Not Installed');
    expect(canWatch(half)).toBe(false);
  });

  it('is seen when nothing is left or out', () => {
    expect(isSeen(view({ 1: 'ss', 2: 'ssu' }, 2))).toBe(true);
    expect(isSeen(view({ 1: 'ss', 2: 'mm' }, 2))).toBe(false);
  });

  it('never waits for a special, and starts over when all were seen', () => {
    expect(formatWatchLabel(view({ 0: 'sml', 1: 's' }, 0))).toBe('Watch Special 3');
    expect(formatWatchLabel(view({ 0: 'ssm', 1: 's' }, 0))).toBe('Watch Special 1');
  });

  it('has the cover, size, status and downloads of its own', () => {
    const second = view({ 1: 'ss', 2: 'slu' }, 2, {
      sizeGB: 4,
      seasons: [{ number: 2, poster: 'second.jpg', overview: '' }],
      overview: 'About the show',
      downloads: [createDownload({ id: 'a', season: 1 }), createDownload({ id: 'b', season: 2 })],
    });
    expect(second).toMatchObject({
      poster: 'second.jpg',
      overview: 'About the show',
      sizeGB: 2,
      episodesCount: 3,
      releaseStatus: 'Releasing',
      downloads: [{ id: 'b' }],
    });
    expect(view({ 1: 'ss', 2: 'uu' }, 2).releaseStatus).toBe('Upcoming');
  });

  it('is not called finished while the dates of its episodes are unknown', () => {
    const episodes = season(1, 'smm').map((e, i) => (i ? { ...e, airDate: '' } : e));
    const statusOf = (releaseStatus: string, from = 0) => {
      const own = episodes.slice(from);
      const [group] = groupEpisodesBySeason(own, TODAY);
      return toSeasonItem(createItem({ episodes: own, releaseStatus }), group, TODAY).releaseStatus;
    };
    expect(statusOf('Releasing')).toBe('Releasing');
    expect(statusOf('Releasing', 1)).toBe('');
    expect(statusOf('Finished')).toBe('Finished');
  });

  it('takes a last season without any date as announced while the title goes on', () => {
    const undated = season(2, 'mm').map((e) => ({ ...e, airDate: '' }));
    const statusOf = (releaseStatus: string, first = season(1, 'ss'), second = undated) => {
      const episodes = [...first, ...second];
      const group = groupEpisodesBySeason(episodes, TODAY)[1];
      return toSeasonItem(createItem({ episodes, releaseStatus }), group, TODAY).releaseStatus;
    };
    expect(statusOf('Releasing')).toBe('Upcoming');
    // Only the first day is known
    expect(statusOf('Releasing', undefined, [{ ...undated[0], airDate: '2026-09-01' }, undated[1]])).toBe('Upcoming');
    expect(statusOf('Releasing', undefined, [{ ...undated[0], airDate: '2026-01-01' }, undated[1]])).toBe('Releasing');
    expect(statusOf('Finished')).toBe('Finished');
    // Nobody wrote down any date, so it may be out
    expect(statusOf('Releasing', season(1, 'mm').map((e) => ({ ...e, airDate: '' })))).toBe('');
  });
});

describe('hasSeasonPages', () => {
  it('divides a title unless one season is all there is', () => {
    const groups = (states: Record<number, string>) =>
      groupEpisodesBySeason(
        Object.entries(states).flatMap(([n, s]) => season(Number(n), s)),
        TODAY
      );
    expect(hasSeasonPages(groups({ 1: 's' }))).toBe(false);
    expect(hasSeasonPages(groups({ 0: 's', 1: 's' }))).toBe(true);
  });
});
