import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { EpisodeList } from '../EpisodeList';
import { getEpisodeDisplayState, localTodayIso } from '../episodeDisplayState';
import { SeasonEpisodesPanel } from '../../../features/detail/SeasonEpisodesPanel';
import { WatchEpisodeSidebar } from '../../../features/watch/WatchEpisodeSidebar';
import { EpisodeItem } from '../../../types';
import { SeasonGroup } from '../../../utils/seasons';
import { createDownload, createItem } from '../../../utils/__tests__/fixtures';

const noop = () => {};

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
      showWatchedCheck: false,
      progressPct: 40,
    });
  });

  it('preserves watched checkmark when playing or resuming a rewatch', () => {
    const playingRewatch = getEpisodeDisplayState(
      createEpisode({ season: 1, number: 4, watched: true, progressPct: 35 }),
      { playingSeason: 1, playingEpisode: 4 }
    );
    expect(playingRewatch).toEqual({
      state: 'playing',
      showWatchedCheck: true,
      progressPct: 35,
    });

    const pausedRewatch = getEpisodeDisplayState(
      createEpisode({ season: 1, number: 4, watched: true, progressPct: 45 })
    );
    expect(pausedRewatch).toEqual({
      state: 'in-progress',
      showWatchedCheck: true,
      progressPct: 45,
    });
  });

  it('returns in-progress when progressPct is positive and not playing', () => {
    expect(
      getEpisodeDisplayState(createEpisode({ watched: false, progressPct: 62 }))
    ).toEqual({
      state: 'in-progress',
      showWatchedCheck: false,
      progressPct: 62,
    });
  });

  it('returns watched when watched is true and progressPct is zero or missing', () => {
    expect(
      getEpisodeDisplayState(createEpisode({ watched: true, progressPct: 0 }))
    ).toEqual({
      state: 'watched',
      showWatchedCheck: true,
      progressPct: 0,
    });
    expect(
      getEpisodeDisplayState(createEpisode({ watched: true }))
    ).toEqual({
      state: 'watched',
      showWatchedCheck: true,
      progressPct: 0,
    });
  });

  it('returns unwatched by default and handles Season 0 without falling back to Season 1', () => {
    expect(
      getEpisodeDisplayState(createEpisode({ watched: false, progressPct: 0 }))
    ).toEqual({
      state: 'unwatched',
      showWatchedCheck: false,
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
    expect(getEpisodeDisplayState(createEpisode({ progressPct: Number.NaN })).state).toBe('unwatched');
  });
});

describe('EpisodeList rendering', () => {
  const sampleEpisodes: EpisodeItem[] = [
    createEpisode({ number: 1, title: 'Pilot', watched: true, progressPct: 0 }),
    createEpisode({ number: 2, title: 'Rewatch Ep', watched: true, progressPct: 45 }),
    createEpisode({ number: 3, title: 'Active Ep', watched: false, progressPct: 20 }),
    createEpisode({ number: 4, title: 'Fresh Ep', watched: false, durationMin: 0 }),
    createEpisode({
      number: 5,
      title: 'Upcoming Ep',
      downloaded: false,
      airDate: '2026-12-30T15:00:00Z',
      durationMin: 24,
    }),
  ];

  it('renders comfortable density with Resume badge, progress bar, rewatch checkmark, upcoming badge, and accessible buttons', () => {
    const html = renderToStaticMarkup(
      <EpisodeList
        item={createItem({
          resumeSeason: 1,
          resumeEpisode: 2,
          downloads: [
            createDownload({
              season: 1,
              step: 'downloading',
              progressPct: 55,
              episodes: [{ number: 5, progressPct: 55 }],
            }),
          ],
        })}
        seasonGroups={[createGroup(sampleEpisodes, 1)]}
        activeSeason={1}
        density="comfortable"
        showResumeBadge={true}
        todayIso="2026-12-23"
        onSelectSeason={noop}
        onSelectEpisode={noop}
      />
    );

    expect(html).not.toContain('role="button"');
    expect(html).toContain('<button type="button"');
    expect(html).toContain('Episodes');
    expect(html).toContain('4/5');
    expect(html).toContain('Pilot');
    expect(html).toContain('Watched');
    expect(html).toContain('Rewatch Ep');
    expect(html).toContain('Resume');
    expect(html).toContain('In Progress');
    expect(html).toContain('title="Watched"');
    expect(html).toContain('style="width:45%"');
    expect(html).toContain('style="width:20%"');
    expect(html).toContain('Upcoming');
    expect(html).toContain('Airs Dec 30, 2026');
    expect(html).toContain('55%');
    expect(html).toContain('data-lpignore="true"');
    expect(html).toContain('data-1p-ignore="true"');
    // No literal 0 leaked between tags
    expect(html).not.toMatch(/>0</);
  });

  it('renders compact density with Playing accent badge and no Resume badge', () => {
    const html = renderToStaticMarkup(
      <EpisodeList
        item={createItem({ resumeSeason: 1, resumeEpisode: 2 })}
        seasonGroups={[createGroup(sampleEpisodes, 1)]}
        activeSeason={1}
        density="compact"
        playingSeason={1}
        playingEpisode={3}
        showResumeBadge={false}
        todayIso="2026-12-23"
        onSelectSeason={noop}
        onSelectEpisode={noop}
      />
    );

    expect(html).not.toContain('role="button"');
    expect(html).toContain('aria-current="true"');
    expect(html).toContain('border-accent');
    expect(html).toContain('Playing');
    expect(html).toContain('In Progress');
    expect(html).toContain('Watched');
    expect(html).not.toContain('Resume');
    expect(html).toContain('style="width:45%"');
    expect(html).toContain('Upcoming');
    expect(html).toContain('data-lpignore="true"');
    expect(html).toContain('data-1p-ignore="true"');
    expect(html).not.toMatch(/>0</);
  });

  it('preserves Season 0 codes and tab labels in multi-season lists', () => {
    const specials = createGroup(
      [createEpisode({ season: 0, number: 1, title: 'OVA Special' })],
      0
    );
    const season1 = createGroup(
      [createEpisode({ season: 1, number: 1, title: 'First Episode' })],
      1
    );

    const detailHtml = renderToStaticMarkup(
      <EpisodeList
        item={createItem()}
        seasonGroups={[specials, season1]}
        activeSeason={0}
        density="comfortable"
        onSelectSeason={noop}
        onSelectEpisode={noop}
      />
    );

    expect(detailHtml).toContain('Season 0');
    expect(detailHtml).toContain('S0·E1');
    expect(detailHtml).toContain('OVA Special');
    expect(detailHtml).toContain('aria-pressed="true"');

    const watchHtml = renderToStaticMarkup(
      <EpisodeList
        item={createItem()}
        seasonGroups={[specials, season1]}
        activeSeason={0}
        density="compact"
        playingSeason={0}
        playingEpisode={1}
        onSelectSeason={noop}
        onSelectEpisode={noop}
      />
    );

    expect(watchHtml).toContain('S0');
    expect(watchHtml).toContain('S0·E1');
    expect(watchHtml).toContain('aria-current="true"');
    expect(watchHtml).toContain('Playing');
  });
});

describe('Episode list wrappers', () => {
  it('keeps Delete Season button in SeasonEpisodesPanel for admins on multi-season downloaded titles', () => {
    const html = renderToStaticMarkup(
      <SeasonEpisodesPanel
        item={createItem()}
        seasonGroups={[
          createGroup([createEpisode({ season: 1, number: 1 })], 1),
          createGroup([createEpisode({ season: 2, number: 1 })], 2),
        ]}
        activeSeason={2}
        isAdmin={true}
        onSelectSeason={noop}
        onWatchEpisode={noop}
        onDeleteSeason={noop}
      />
    );

    expect(html).toContain('Delete Season 2');
  });

  it('hides Delete Season for Season 0 and when only one regular season is installed', () => {
    const s0AndS1 = [
      createGroup([createEpisode({ season: 0, number: 1 })], 0),
      createGroup([createEpisode({ season: 1, number: 1 })], 1),
    ];
    const onS0 = renderToStaticMarkup(
      <SeasonEpisodesPanel
        item={createItem()}
        seasonGroups={s0AndS1}
        activeSeason={0}
        isAdmin={true}
        onSelectSeason={noop}
        onWatchEpisode={noop}
        onDeleteSeason={noop}
      />
    );
    expect(onS0).not.toContain('Delete Season');

    const onSoleRegular = renderToStaticMarkup(
      <SeasonEpisodesPanel
        item={createItem()}
        seasonGroups={s0AndS1}
        activeSeason={1}
        isAdmin={true}
        onSelectSeason={noop}
        onWatchEpisode={noop}
        onDeleteSeason={noop}
      />
    );
    expect(onSoleRegular).not.toContain('Delete Season');

    const s1InstalledS2Missing = [
      createGroup([createEpisode({ season: 1, number: 1, downloaded: true })], 1),
      createGroup([createEpisode({ season: 2, number: 1, downloaded: false })], 2),
    ];
    const withUninstalledS2 = renderToStaticMarkup(
      <SeasonEpisodesPanel
        item={createItem()}
        seasonGroups={s1InstalledS2Missing}
        activeSeason={1}
        isAdmin={true}
        onSelectSeason={noop}
        onWatchEpisode={noop}
        onDeleteSeason={noop}
      />
    );
    expect(withUninstalledS2).not.toContain('Delete Season');

    const s0S1S2 = [
      createGroup([createEpisode({ season: 0, number: 1 })], 0),
      createGroup([createEpisode({ season: 1, number: 1 })], 1),
      createGroup([createEpisode({ season: 2, number: 1 })], 2),
    ];
    const onS0WithTwoRegular = renderToStaticMarkup(
      <SeasonEpisodesPanel
        item={createItem()}
        seasonGroups={s0S1S2}
        activeSeason={0}
        isAdmin={true}
        onSelectSeason={noop}
        onWatchEpisode={noop}
        onDeleteSeason={noop}
      />
    );
    expect(onS0WithTwoRegular).not.toContain('Delete Season');
  });

  it('keeps undownloaded episodes clickable for admins and disabled for non-admins in WatchEpisodeSidebar', () => {
    const groups = [
      createGroup([createEpisode({ number: 1, downloaded: false, title: 'Missing Ep' })], 1),
    ];

    const adminHtml = renderToStaticMarkup(
      <WatchEpisodeSidebar
        item={createItem()}
        seasonGroups={groups}
        browsingSeason={1}
        playingSeason={1}
        playingEpisode={2}
        isAdmin={true}
        onSelectBrowsingSeason={noop}
        onSelectEpisode={noop}
        onOpenReleases={noop}
      />
    );
    const viewerHtml = renderToStaticMarkup(
      <WatchEpisodeSidebar
        item={createItem()}
        seasonGroups={groups}
        browsingSeason={1}
        playingSeason={1}
        playingEpisode={2}
        isAdmin={false}
        onSelectBrowsingSeason={noop}
        onSelectEpisode={noop}
        onOpenReleases={noop}
      />
    );

    expect(adminHtml).toContain('Missing Ep');
    expect(adminHtml).not.toContain('disabled=""');
    expect(viewerHtml).toContain('Missing Ep');
    expect(viewerHtml).toContain('disabled=""');
  });
});
