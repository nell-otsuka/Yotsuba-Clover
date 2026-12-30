import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AnimeReport } from '../../../api/animeApi';
import { animeApi } from '../../../api/animeApi';
import type { AnimeSource, GeneralSettings } from '../../../api/settingsApi';
import { summarizeMove } from '../animeMove';
import { AnimeSettings } from '../AnimeSettings';

const report: AnimeReport = {
  series: [
    { title: 'Harbour Stories', entries: [1, 2, 3], unplaced: [{ season: 0, number: 4 }], doubled: [{ season: 1, number: 7 }] },
    { title: 'Winter Post', entries: [], unplaced: [{ season: 1, number: 1 }], doubled: [] },
  ],
  movies: [{ title: 'Harbour Film', entry: 9 }, { title: 'Snow Film', entry: null }],
};

function renderSettings(source: AnimeSource, onUpdate = vi.fn(async () => true)) {
  const settings = { animeSeries: source, animeMovies: source } as GeneralSettings;
  render(<AnimeSettings settings={settings} saving={false} onUpdate={onUpdate} />);
  return { user: userEvent.setup(), onUpdate };
}

async function choose(user: ReturnType<typeof userEvent.setup>, setting: string, source: string) {
  await user.click(screen.getByRole('button', { name: new RegExp(setting) }));
  await user.click(screen.getByRole('option', { name: source }));
}

describe('AnimeSettings', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows what will change before anime follows AniList', async () => {
    vi.spyOn(animeApi, 'getReport').mockResolvedValue(report);
    const { user, onUpdate } = renderSettings('tmdb');
    await choose(user, 'Anime Series', 'AniList');
    expect(await screen.findByText('1 series becomes 3 cards.')).toBeVisible();
    expect(screen.getByText('Winter Post')).toBeVisible();
    expect(onUpdate).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Use AniList' }));
    expect(onUpdate).toHaveBeenCalledExactlyOnceWith({ animeSeries: 'anilist' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('cannot go on without the report', async () => {
    vi.spyOn(animeApi, 'getReport').mockRejectedValue(new Error('Jellyfin does not answer'));
    const { user, onUpdate } = renderSettings('tmdb');
    await choose(user, 'Anime Movies', 'AniList');
    expect(await screen.findByRole('alert')).toHaveTextContent('Jellyfin does not answer');
    expect(screen.getByRole('button', { name: 'Use AniList' })).toBeDisabled();
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('goes back without a question', async () => {
    const { user, onUpdate } = renderSettings('anilist');
    await choose(user, 'Anime Movies', 'TMDB');
    expect(onUpdate).toHaveBeenCalledExactlyOnceWith({ animeMovies: 'tmdb' });
  });

  it('says where the seasons of a series come from', async () => {
    const { user, onUpdate } = renderSettings('tmdb');
    expect(screen.getByText('One card per series, TVDB seasons')).toBeVisible();
    expect(screen.getByText('All details from TMDB')).toBeVisible();
    await choose(user, 'Anime Series', 'TMDB + TVDB');
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('names only what does not fit', () => {
    const { problems } = summarizeMove(report, 'animeSeries');
    expect(problems.map(({ lines }) => lines)).toEqual([
      ['Winter Post'],
      ['Harbour Stories: Special 4'],
      ['Harbour Stories: S1 E7'],
    ]);
    expect(summarizeMove(report, 'animeMovies')).toMatchObject({
      headline: '1 movie gets the details of AniList.',
      problems: [{ lines: ['Snow Film'] }],
    });
  });
});
