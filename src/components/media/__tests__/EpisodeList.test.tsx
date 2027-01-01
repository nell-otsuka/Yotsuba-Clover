import type { ComponentProps } from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { EpisodeList } from '../EpisodeList';
import { getEpisodeDisplayState, localTodayIso } from '../episodeDisplayState';
import { WatchEpisodeSidebar } from '../../../features/watch/WatchEpisodeSidebar';
import { EpisodeItem } from '../../../types';
import { SeasonGroup } from '../../../utils/seasons';
import { createDownload, createItem } from '../../../utils/__tests__/fixtures';

function createEpisode(patch: Partial<EpisodeItem> = {}): EpisodeItem {
  return {
    season: 1,
    number: 1,
    title: 'Episode Title',
    overview: 'Episode overview',
    durationMin: 24,
    airDate: '2026-01-10',
    still: 'still.jpg',
    downloaded: true,
    watched: false,
    ...patch,
  };
}

function createGroup(episodes: EpisodeItem[], seasonNum = 1): SeasonGroup {
  const downloadedCount = episodes.filter((e) => e.downloaded).length;
  return {
    seasonNum,
    year: '2026',
    episodes,
    total: episodes.length,
    downloadedCount,
    allReady: downloadedCount === episodes.length && episodes.length > 0,
    partial: downloadedCount > 0 && downloadedCount < episodes.length,
  };
}

describe('localTodayIso', () => {
  it('formats local calendar year, month, and day with zero padding', () => {
    expect(localTodayIso(new Date(2026, 0, 5, 23, 59, 0))).toBe('2026-01-05');
    expect(localTodayIso(new Date(2026, 11, 23, 0, 1, 0))).toBe('2026-12-23');
  });
});

describe('getEpisodeDisplayState', () => {
  it('returns playing when season and episode match the active playback', () => {
    const result = getEpisodeDisplayState(
      createEpisode({ season: 2, number: 3, watched: false, progressPct: 40 }),
      { playingSeason: 2, playingEpisode: 3 }
    );
    expect(result).toEqual({
      state: 'playing',
      progressPct: 40,
    });
  });

  it('shows a watched episode as playing or as watched, nothing in between', () => {
    const playing = getEpisodeDisplayState(
      createEpisode({ season: 1, number: 4, watched: true, progressPct: 35 }),
      { playingSeason: 1, playingEpisode: 4 }
    );
    expect(playing).toEqual({
      state: 'playing',
      progressPct: 35,
    });

    const watched = getEpisodeDisplayState(
      createEpisode({ season: 1, number: 4, watched: true, progressPct: 45 })
    );
    expect(watched).toEqual({
      state: 'watched',
      progressPct: 0,
    });
  });

  it('returns in-progress when progressPct is positive and not playing', () => {
    expect(getEpisodeDisplayState(createEpisode({ watched: false, progressPct: 62 }))).toEqual({
      state: 'in-progress',
      progressPct: 62,
    });
  });

  it('returns watched when watched is true and progressPct is zero or missing', () => {
    expect(getEpisodeDisplayState(createEpisode({ watched: true, progressPct: 0 }))).toEqual({
      state: 'watched',
      progressPct: 0,
    });
    expect(getEpisodeDisplayState(createEpisode({ watched: true }))).toEqual({
      state: 'watched',
      progressPct: 0,
    });
  });

  it('returns unwatched by default and handles Season 0 without falling back to Season 1', () => {
    expect(getEpisodeDisplayState(createEpisode({ watched: false, progressPct: 0 }))).toEqual({
      state: 'unwatched',
      progressPct: 0,
    });

    expect(
      getEpisodeDisplayState(createEpisode({ season: 0, number: 1 }), {
        playingSeason: 0,
        playingEpisode: 1,
      }).state
    ).toBe('playing');

    expect(
      getEpisodeDisplayState(createEpisode({ season: 0, number: 1 }), {
        playingSeason: 1,
        playingEpisode: 1,
      }).state
    ).toBe('unwatched');
  });

  it('clamps out-of-range progress percentages safely', () => {
    expect(getEpisodeDisplayState(createEpisode({ progressPct: 140 })).progressPct).toBe(100);
    expect(getEpisodeDisplayState(createEpisode({ progressPct: -10 })).state).toBe('unwatched');
    expect(getEpisodeDisplayState(createEpisode({ progressPct: Number.NaN })).state).toBe(
      'unwatched'
    );
  });
});

describe('EpisodeList', () => {
  const sampleEpisodes: EpisodeItem[] = [
    createEpisode({ number: 1, title: 'Pilot', watched: true, progressPct: 0 }),
    createEpisode({ number: 2, title: 'Seen Ep', watched: true, progressPct: 45 }),
    createEpisode({ number: 3, title: 'Active Ep', watched: false, progressPct: 20 }),
    createEpisode({ number: 4, title: 'Fresh Ep', watched: false, durationMin: 0 }),
    createEpisode({
      number: 5,
      title: 'Upcoming Ep',
      downloaded: false,
      airDate: '2026-12-30T15:00:00Z',
    }),
  ];

  function renderList(props: Partial<ComponentProps<typeof EpisodeList>> = {}) {
    const onSelectEpisode = vi.fn();
    const onSelectSeason = vi.fn();
    render(
      <EpisodeList
        item={createItem()}
        seasonGroups={[createGroup(sampleEpisodes)]}
        activeSeason={1}
        layout="cards"
        todayIso="2026-12-23"
        onSelectSeason={onSelectSeason}
        onSelectEpisode={onSelectEpisode}
        {...props}
      />
    );
    return { user: userEvent.setup(), onSelectEpisode, onSelectSeason };
  }

  const episode = (title: string) => screen.getByRole('button', { name: new RegExp(title) });

  it('says on each card what was watched, how much is left and what is downloading', async () => {
    const { user, onSelectEpisode } = renderList({
      item: createItem({
        resumeSeason: 1,
        resumeEpisode: 2,
        downloads: [
          createDownload({ progressPct: 55, episodes: [{ number: 5, progressPct: 55 }] }),
        ],
      }),
    });
    expect(screen.getByRole('heading', { name: /Episodes/ })).toHaveTextContent('4 / 5 Installed');
    for (const title of ['Pilot', 'Seen Ep']) {
      expect(within(episode(title)).getByLabelText('Watched')).toBeInTheDocument();
      expect(episode(title)).not.toHaveTextContent('left');
    }
    expect(within(episode('Active Ep')).queryByLabelText('Watched')).not.toBeInTheDocument();
    expect(episode('Active Ep')).toHaveTextContent('19m left');
    // Its length is unknown, which is not a length of 0
    expect(within(episode('Fresh Ep')).queryByText(/^0/)).not.toBeInTheDocument();
    expect(episode('Upcoming Ep')).toHaveTextContent('Downloading 55%');
    expect(episode('Upcoming Ep')).toBeDisabled();

    await user.click(episode('Active Ep'));
    expect(onSelectEpisode).toHaveBeenCalledExactlyOnceWith(sampleEpisodes[2], 1);
  });

  it('marks the playing episode in rows, and says when the next one airs', () => {
    renderList({ layout: 'rows', playing: { season: 1, episode: 3, pct: 64 } });
    expect(screen.getByRole('button', { current: true })).toBe(episode('Active Ep'));
    expect(episode('Active Ep')).toHaveTextContent('Now Playing');
    expect(screen.getAllByText('Now Playing')).toHaveLength(1);
    expect(episode('Upcoming Ep')).toHaveTextContent('Airs Dec 30, 2026');
  });

  it('has a bar only on a started episode, which follows the video while it plays', () => {
    const bars = () =>
      [...document.querySelectorAll<HTMLElement>('[style*="width"]')].map((bar) => [
        bar.closest('button'),
        bar.style.width,
      ]);
    renderList();
    expect(bars()).toEqual([[episode('Active Ep'), '20%']]);
    cleanup();
    renderList({ layout: 'rows', playing: { season: 1, episode: 3, pct: 64 } });
    expect(bars()).toEqual([[episode('Active Ep'), '64%']]);
  });

  it.each(['cards', 'rows'] as const)('finds an episode by its name in %s', async (layout) => {
    const { user } = renderList({ layout });
    const filter = screen.getByRole('textbox', { name: 'Filter episodes' });
    expect(filter).toHaveAttribute('data-lpignore', 'true');
    expect(filter).toHaveAttribute('data-1p-ignore', 'true');
    await user.type(filter, 'fresh');
    expect(episode('Fresh Ep')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Pilot/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear filter' }));
    expect(episode('Pilot')).toBeInTheDocument();
  });

  it.each(['cards', 'rows'] as const)('keeps specials apart from season 1 in %s', async (layout) => {
    const special = createEpisode({ season: 0, number: 1, title: 'OVA Special' });
    const { user, onSelectEpisode, onSelectSeason } = renderList({
      layout,
      seasonGroups: [createGroup([special], 0), createGroup([createEpisode({ title: 'First' })], 1)],
      activeSeason: 0,
      playing: { season: 0, episode: 1 },
    });
    expect(episode('OVA Special')).toHaveTextContent('Special 1');
    expect(episode('OVA Special')).toHaveAttribute('aria-current', 'true');
    expect(screen.queryByRole('button', { name: /First/ })).not.toBeInTheDocument();
    await user.click(episode('OVA Special'));
    expect(onSelectEpisode).toHaveBeenCalledExactlyOnceWith(special, 0);

    const seasons = screen.getByRole('button', { name: 'Season' });
    expect(seasons).toHaveTextContent('Specials');
    await user.click(seasons);
    await user.click(screen.getByRole('option', { name: /Season 1/ }));
    expect(onSelectSeason).toHaveBeenCalledExactlyOnceWith(1);
  });

  it.each([
    ['cards', 'Episode 5.5'],
    ['rows', 'Ep 5.5'],
  ] as const)('puts a recap between its neighbours in %s', (layout, label) => {
    renderList({
      layout,
      seasonGroups: [
        createGroup([
          createEpisode({ number: 5, title: 'Fifth' }),
          createEpisode({
            season: 0,
            number: 1,
            specialKind: 'recap',
            displaySeason: 1,
            afterEpisode: 5,
            title: 'Looking Back',
          }),
          createEpisode({ number: 6, title: 'Sixth' }),
        ]),
      ],
    });
    expect(episode('Looking Back')).toHaveTextContent(label);
    expect(within(episode('Looking Back')).getByText('Recap')).toBeInTheDocument();
    expect(screen.getAllByText('Recap')).toHaveLength(1);
  });

  it('shows AniList numbers for special-backed entries and hides Pick Release on unlisted episodes', () => {
    const listed = createEpisode({
      season: 0,
      number: 42,
      place: 1,
      title: 'Part One',
      downloaded: false,
      airDate: '2026-12-20',
    });
    const unlisted = createEpisode({
      season: undefined,
      number: 2,
      place: 2,
      unlisted: true,
      title: 'Episode 2',
      downloaded: false,
      airDate: '2026-12-20',
      still: '',
    });
    renderList({
      item: createItem({ id: 'al-3', entryId: 3, releaseStatus: 'Finished', joined: undefined }),
      seasonGroups: [createGroup([listed, unlisted], 1)],
      activeSeason: 1,
      onPickRelease: vi.fn(),
    });
    expect(episode('Part One')).toHaveTextContent('Episode 1');
    expect(episode('Part One')).not.toHaveTextContent('Special 42');
    expect(episode('Part One')).toHaveTextContent('Pick Release');
    expect(episode('Part One')).toBeEnabled();
    expect(episode('Episode 2')).toHaveTextContent('Not Installed');
    expect(episode('Episode 2')).not.toHaveTextContent('Pick Release');
    expect(episode('Episode 2')).toBeDisabled();
  });
});

describe('WatchEpisodeSidebar', () => {
  it('lets only an admin pick a release for an episode that is missing', async () => {
    const user = userEvent.setup();
    const onOpenReleases = vi.fn();
    const item = createItem();
    const sidebar = (isAdmin: boolean) => (
      <WatchEpisodeSidebar
        item={item}
        seasonGroups={[createGroup([createEpisode({ downloaded: false, title: 'Missing Ep' })])]}
        browsingSeason={1}
        playingSeason={1}
        playingEpisode={2}
        isAdmin={isAdmin}
        onSelectBrowsingSeason={vi.fn()}
        onSelectEpisode={vi.fn()}
        onOpenReleases={onOpenReleases}
      />
    );
    const { rerender } = render(sidebar(false));
    const missing = screen.getByRole('button', { name: /Missing Ep/ });
    expect(missing).toBeDisabled();
    rerender(sidebar(true));
    await user.click(missing);
    expect(onOpenReleases).toHaveBeenCalledExactlyOnceWith(item, 1, 1);
  });
});
