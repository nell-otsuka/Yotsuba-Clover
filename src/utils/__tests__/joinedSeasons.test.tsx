import { render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { listEpisodeMarks } from '../../components/media/markActions';
import { EpisodeList } from '../../components/media/EpisodeList';
import { DetailView } from '../../features/detail/DetailView';
import { EpisodeItem, MediaItem } from '../../types';
import { buildAniListQuery } from '../anilist';
import { deleteSeasonRequest } from '../confirmations';
import { nameDownload } from '../downloads';
import { mergeSchedule } from '../schedule';
import { toSeasonItem } from '../seasonItem';
import { getAdjacentEpisodes, groupEpisodesBySeason, groupForDisplay } from '../seasons';
import { formatWatchLabel } from '../watchAction';
import { applyMark } from '../watchProgress';
import { createDownload, createItem } from './fixtures';

const LENGTHS = [13, 11, 9, 6];
const joined = {
  1: { from: 1, to: 13 },
  2: { from: 14, to: 24 },
  3: { from: 25, to: 33 },
  4: { from: 34, to: 39 },
};
const episode = (season: number, number: number, week: number): EpisodeItem => ({
  season,
  number,
  title: `Episode ${number}`,
  overview: '',
  durationMin: 24,
  airDate: new Date(Date.UTC(2020, 0, 5 + week * 7)).toISOString().slice(0, 10),
  still: '',
  downloaded: true,
  watched: season === 1 || (season === 2 && number < 3),
});
const episodes = LENGTHS.flatMap((length, s) =>
  Array.from({ length }, (_, i) => ({ season: s + 1, number: i + 1 }))
).map(({ season, number }, week) => episode(season, number, week));
const special = episode(0, 1, 5);

const show = createItem({
  jellyfinId: 'show',
  episodes,
  joined,
  seasonsCount: 1,
  resumeSeason: 2,
  resumeEpisode: 3,
  resumeMinutes: 5,
  isDetailLoaded: true,
});
const split: MediaItem = { ...show, joined: undefined, seasonsCount: 4 };

const seasonsOf = (item: MediaItem) => groupForDisplay(item).map((g) => [g.seasonNum, g.total]);
const noop = () => {};
const renderPage = (item: MediaItem, season?: number) =>
  renderToStaticMarkup(
    <DetailView
      item={item}
      season={season}
      allItems={[]}
      capabilities={{
        isAdmin: true,
        canViewAdmin: true,
        hasExternalPlayers: false,
        aniListConnected: false,
      }}
      navigation={{
        onBack: noop,
        onOpenItem: noop,
        onOpenSeason: noop,
        onWatchItem: noop,
        onWatchEpisode: noop,
        onPlayMpv: noop,
      }}
      actions={{
        onRewatch: noop,
        onStopRewatch: async () => {},
        onDeleteSeason: noop,
        onOpenReleases: noop,
        onDeleteTitle: noop,
        onFetchSubtitles: noop,
        onMark: noop,
        onToggleInCatalog: noop,
        onAniListChanged: noop,
        onNotify: noop,
      }}
    />
  );

describe('A run that is divided into seasons elsewhere', () => {
  it('is one list, next to its specials, and divided until that is known', () => {
    expect(seasonsOf(show)).toEqual([[1, 39]]);
    expect(seasonsOf({ ...show, episodes: [special, ...episodes] })).toEqual([
      [1, 39],
      [0, 1],
    ]);
    expect(seasonsOf(split)).toEqual([
      [1, 13],
      [2, 11],
      [3, 9],
      [4, 6],
    ]);
  });

  it('opens that list from the old address of a season', () => {
    const withSpecials = { ...show, episodes: [special, ...episodes] };
    for (const item of [show, withSpecials]) {
      const page = renderPage(item, 3);
      expect(page).toContain('More actions for Episode 39');
      expect(page).not.toContain('Season 3');
    }
    expect(renderPage(split, 3)).toContain('Season 3');
  });

  it('goes on at its running number, and files keep their own', () => {
    expect(formatWatchLabel(show)).toBe('Resume Episode 16');
    expect(formatWatchLabel(split)).toBe('Resume S2 Episode 3');
    const [group] = groupForDisplay(show);
    expect(toSeasonItem(show, group)).toMatchObject({ resumeSeason: 2, resumeEpisode: 3 });
    const { next } = getAdjacentEpisodes(episodes, 1, 13);
    expect(next).toMatchObject({ season: 2, number: 1 });
    expect(buildAniListQuery(show, groupEpisodesBySeason(episodes), 2, 1)).toMatchObject({
      season: 2,
      episode: 1,
      before: [{ count: 13 }],
    });
  });

  it('marks the episode of the real season', () => {
    const [{ episodes: shown }] = groupForDisplay(show);
    const onMark = vi.fn();
    listEpisodeMarks(shown[15], [], onMark)[0].onSelect();
    const choice = { watched: true, episodes: [{ season: 2, number: 3 }] };
    expect(onMark).toHaveBeenCalledWith(choice);
    const seen = applyMark(show, choice).episodes!.filter((e) => e.watched);
    expect(seen.at(-1)).toMatchObject({ season: 2, number: 3 });
  });

  it('shows a download only on the episodes it holds', () => {
    const download = createDownload({ season: 2, episodes: [{ number: 3, progressPct: 40 }] });
    const item = {
      ...show,
      episodes: episodes.map((e) => ({ ...e, downloaded: false })),
      downloads: [download],
    };
    render(
      <EpisodeList
        item={item}
        seasonGroups={groupForDisplay(item)}
        activeSeason={1}
        layout="rows"
        onSelectEpisode={noop}
      />
    );
    expect(screen.getAllByRole('button', { name: /Downloading 40%/ })).toEqual([
      screen.getByRole('button', { name: /Ep 16/ }),
    ]);
    expect(nameDownload({ ...download, joined })).toBe('Sample Show Episode 16');
    expect(nameDownload({ ...download, joined, episodes: [] })).toBe('Sample Show Episodes 14-24');
  });

  it('has no season in the schedule and in questions', () => {
    const upcoming = [{ label: 'S2 E3 The Second Bell', airDate: '2030-01-01' }];
    const subtitleOf = (item: MediaItem) => mergeSchedule([], [{ ...item, upcoming }])[0].subtitle;
    expect(subtitleOf(show)).toBe('E16 The Second Bell');
    expect(subtitleOf(split)).toBe('S2 E3 The Second Bell');
    expect(deleteSeasonRequest(show, 2, noop).title).toBe('Delete Episodes 14-24?');
  });
});
