import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { subtitlesApi } from '../../../api/subtitlesApi';
import type { SeriesSubtitleTrack } from '../../../api/subtitlesApi';
import { createEpisode } from '../../../hooks/__tests__/watchFixtures';
import { createItem } from '../../../utils/__tests__/fixtures';
import { SubtitlesModal } from '../SubtitlesModal';

const series = createItem({
  id: 'series-1',
  tmdbId: 42,
  jellyfinId: 'jf-series-1',
  episodes: [
    createEpisode(1, { season: 0, jellyfinEpisodeId: 'ep-0-1' }),
    createEpisode(1, { jellyfinEpisodeId: 'ep-1-1' }),
    createEpisode(2, { jellyfinEpisodeId: 'ep-1-2' }),
  ],
});

function renderModal(season: number) {
  render(
    <SubtitlesModal
      request={{ item: series, season, episode: 1 }}
      onClose={vi.fn()}
      onAskConfirm={vi.fn()}
      onFailed={vi.fn()}
    />
  );
  return userEvent.setup();
}

const tab = (name: string) => screen.getByRole('tab', { name });

function expectActiveTab(name: string) {
  expect(screen.getByRole('tab', { selected: true })).toBe(tab(name));
  expect(tab(name)).toHaveFocus();
  expect(screen.getByRole('tabpanel', { name })).toHaveAttribute(
    'id',
    tab(name).getAttribute('aria-controls')
  );
}

beforeEach(() => {
  vi.spyOn(subtitlesApi, 'getState').mockResolvedValue({ providers: [], tracks: [] });
  vi.spyOn(subtitlesApi, 'search').mockResolvedValue({ providers: [], results: [] });
  vi.spyOn(subtitlesApi, 'getSeriesState').mockResolvedValue({ totalEpisodes: 3, tracks: [] });
});

afterEach(() => vi.restoreAllMocks());

describe('SubtitlesModal', () => {
  it('changes only the episodes of a card, not its whole series', async () => {
    const setBatch = vi.spyOn(subtitlesApi, 'setVisibilityBatch').mockResolvedValue({ matchedEpisodes: 2, totalEpisodes: 2 });
    vi.mocked(subtitlesApi.getSeriesState).mockResolvedValue({
      totalEpisodes: 2,
      tracks: [{ signature: 'en', label: 'English', episodeCount: 2, hiddenCount: 0, variantLabels: [] } as unknown as SeriesSubtitleTrack],
    });
    const card = { ...series, id: 'al-7', entryId: 7, episodes: series.episodes };
    render(<SubtitlesModal request={{ item: card }} onClose={vi.fn()} onAskConfirm={vi.fn()} onFailed={vi.fn()} />);
    const user = userEvent.setup();
    expect((await screen.findAllByRole('tab')).map((t) => t.textContent)).toEqual(['This Episode', 'All Episodes']);
    await user.click(tab('All Episodes'));
    expect(subtitlesApi.getSeriesState).toHaveBeenLastCalledWith('jf-series-1', undefined, '0:1-1,1:1-2');
    await user.click(await screen.findByRole('checkbox'));
    expect(setBatch).toHaveBeenCalledWith(expect.objectContaining({ episodes: '0:1-1,1:1-2', season: undefined }));
  });

  it('switches between episode, season and all with the arrow keys, around the ends', async () => {
    const user = renderModal(0);
    expect(await screen.findByText('No subtitles installed')).toBeInTheDocument();
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual([
      'This Special',
      'Specials',
      'All Seasons',
    ]);

    // One press of Tab reaches the tabs, the next one leaves them
    while (document.activeElement !== tab('This Special')) await user.tab();
    expectActiveTab('This Special');
    await user.tab();
    expect(tab('Specials')).not.toHaveFocus();
    await user.tab({ shift: true });

    await user.keyboard('{ArrowRight}');
    expectActiveTab('Specials');
    expect(subtitlesApi.getSeriesState).toHaveBeenLastCalledWith('jf-series-1', 0, undefined);
    await user.keyboard('{ArrowLeft}');
    expectActiveTab('This Special');
    await user.keyboard('{ArrowLeft}');
    expectActiveTab('All Seasons');
    expect(subtitlesApi.getSeriesState).toHaveBeenLastCalledWith('jf-series-1', undefined, undefined);
  });

  it('announces what could not be loaded', async () => {
    vi.mocked(subtitlesApi.getState).mockRejectedValue(new Error('State load failed'));
    vi.mocked(subtitlesApi.search).mockRejectedValue(new Error('Search failed'));
    renderModal(1);
    const alerts = await screen.findAllByRole('alert');
    expect(alerts.map((a) => a.textContent)).toEqual(['State load failed', 'Search failed']);
  });

  it('says what is wrong with a site', async () => {
    vi.mocked(subtitlesApi.getState).mockResolvedValue({
      providers: [
        { name: 'opensubtitlescom', status: 'DownloadLimitExceeded', retry: 'in 2h', healthy: false },
      ],
      tracks: [],
    });
    renderModal(1);
    expect(
      await screen.findByText('opensubtitlescom, daily limit reached (in 2h)')
    ).toBeInTheDocument();
  });

  it('ignores stale rollback and error when scope changes while a batch toggle is in-flight', async () => {
    const seasonTrack: SeriesSubtitleTrack = {
      signature: 'eng:srt',
      label: 'English',
      language: 'eng',
      codec: 'srt',
      isExternal: true,
      forced: false,
      hi: false,
      episodeCount: 2,
      hiddenCount: 0,
      variantLabels: [],
    };
    const allTrack: SeriesSubtitleTrack = {
      ...seasonTrack,
      episodeCount: 3,
      hiddenCount: 3,
    };

    vi.mocked(subtitlesApi.getSeriesState).mockImplementation(async (_id, season) => ({
      totalEpisodes: season === undefined ? 3 : 2,
      tracks: [season === undefined ? allTrack : seasonTrack],
    }));

    let rejectBatch!: (err: Error) => void;
    vi.spyOn(subtitlesApi, 'setVisibilityBatch').mockImplementation(
      () => new Promise((_, reject) => { rejectBatch = reject; })
    );

    const user = renderModal(1);
    expect(await screen.findByText('No subtitles installed')).toBeInTheDocument();

    // Switch to Season 1 tab and start hiding the English track
    await user.click(tab('Season 1'));
    const seasonToggle = await screen.findByRole('checkbox');
    expect(seasonToggle).toHaveAttribute('aria-checked', 'true');
    await user.click(seasonToggle);

    // Switch to All Seasons while setVisibilityBatch for Season 1 is still in-flight
    await user.click(tab('All Seasons'));
    const allToggle = await screen.findByRole('checkbox');
    expect(allToggle).toHaveAttribute('aria-checked', 'false');

    // Reject the in-flight Season 1 batch request: must not roll back All Seasons or show an alert
    await act(async () => {
      rejectBatch(new Error('Batch failed'));
      await Promise.resolve();
    });

    expect(screen.getByRole('checkbox')).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('calls counted season-0 episodes Episode 1 instead of This Special / Special 42', async () => {
    const card = createItem({
      id: 'al-3',
      entryId: 3,
      jellyfinId: 'jf-series-1',
      joined: { 0: { from: -40, to: 2, numbers: { 42: 1, 43: 2 } } },
      episodes: [
        createEpisode(42, { season: 0, place: 1, jellyfinEpisodeId: 'ep-0-42' }),
        createEpisode(43, { season: 0, place: 2, jellyfinEpisodeId: 'ep-0-43' }),
      ],
    });
    render(
      <SubtitlesModal
        request={{ item: card, season: 0, episode: 42 }}
        onClose={vi.fn()}
        onAskConfirm={vi.fn()}
        onFailed={vi.fn()}
      />
    );
    expect(await screen.findByText('No subtitles installed')).toBeInTheDocument();
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['This Episode', 'All Episodes']);
    expect(screen.getAllByRole('button', { name: 'Episode' })[0]).toHaveTextContent('Episode 1');
  });
});
