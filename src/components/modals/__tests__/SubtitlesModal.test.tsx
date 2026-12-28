import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { subtitlesApi } from '../../../api/subtitlesApi';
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
    expect(subtitlesApi.getSeriesState).toHaveBeenLastCalledWith('jf-series-1', 0);
    await user.keyboard('{ArrowLeft}');
    expectActiveTab('This Special');
    await user.keyboard('{ArrowLeft}');
    expectActiveTab('All Seasons');
    expect(subtitlesApi.getSeriesState).toHaveBeenLastCalledWith('jf-series-1', undefined);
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
});
