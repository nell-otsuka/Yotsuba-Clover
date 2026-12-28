import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AniListMatchQuery, AniListMatchResponse } from '../../../api/anilistApi';
import { anilistApi } from '../../../api/anilistApi';
import { AniListMatchDialog } from '../AniListMatchDialog';

function makeQuery(key: string, title: string): AniListMatchQuery {
  return {
    key,
    title,
    isMovie: false,
    season: 1,
    episode: 1,
  };
}

function makeMatch(id: number, title: string): AniListMatchResponse {
  return {
    state: 'confirmed',
    partKey: `part-${id}`,
    media: {
      id,
      format: 'TV',
      episodes: 12,
      year: 2024,
      title: { english: title, romaji: title, native: null },
      cover: null,
    },
    entry: null,
    plan: null,
  };
}

describe('AniListMatchDialog', () => {
  beforeEach(() => {
    vi.spyOn(anilistApi, 'getMatch').mockImplementation(async (query) =>
      makeMatch(query.key === 'show-2' ? 2 : 1, query.title)
    );
    vi.spyOn(anilistApi, 'search').mockResolvedValue({ results: [] });
  });

  afterEach(() => vi.restoreAllMocks());

  it('resets searching state and input when closed and reopened within 180ms', async () => {
    const firstQuery = makeQuery('show-1', 'Show One');
    const dialog = (query: AniListMatchQuery | null) => (
      <AniListMatchDialog
        query={query}
        onClose={vi.fn()}
        onMatched={vi.fn()}
        onNotify={vi.fn()}
      />
    );

    const view = render(dialog(firstQuery));
    fireEvent.click(await screen.findByRole('button', { name: 'Change Entry' }));

    const input = screen.getByRole('textbox', { name: 'Search AniList' });
    fireEvent.change(input, { target: { value: 'Unsaved Draft' } });
    expect(input).toHaveValue('Unsaved Draft');

    // Close and immediately reopen before the 180ms latched exit finishes
    view.rerender(dialog(null));
    view.rerender(dialog(firstQuery));

    expect(screen.queryByRole('textbox', { name: 'Search AniList' })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Change Entry' }));
    expect(screen.getByRole('textbox', { name: 'Search AniList' })).toHaveValue('Show One');
  });

  it('resets searching state and input when switching query.key while open', async () => {
    const firstQuery = makeQuery('show-1', 'Show One');
    const secondQuery = makeQuery('show-2', 'Show Two');
    const dialog = (query: AniListMatchQuery | null) => (
      <AniListMatchDialog
        query={query}
        onClose={vi.fn()}
        onMatched={vi.fn()}
        onNotify={vi.fn()}
      />
    );

    const view = render(dialog(firstQuery));
    fireEvent.click(await screen.findByRole('button', { name: 'Change Entry' }));

    const input = screen.getByRole('textbox', { name: 'Search AniList' });
    fireEvent.change(input, { target: { value: 'Stale Search' } });
    expect(input).toHaveValue('Stale Search');

    view.rerender(dialog(secondQuery));

    expect(screen.queryByRole('textbox', { name: 'Search AniList' })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Change Entry' }));
    expect(screen.getByRole('textbox', { name: 'Search AniList' })).toHaveValue('Show Two');
  });

  it('keeps 3 action buttons on one row instead of forcing a 2-column grid', async () => {
    vi.spyOn(anilistApi, 'getMatch').mockResolvedValue({
      ...makeMatch(1, 'Show One'),
      scoreFormat: 'POINT_10',
      entry: { status: 'CURRENT', progress: 3, score: 8, repeat: 0 },
    });

    render(
      <AniListMatchDialog
        query={makeQuery('show-1', 'Show One')}
        editing={{
          isUnsure: false,
          itemId: 'item-1',
          isWhole: false,
          onEntryShown: vi.fn(),
          onEntrySaved: vi.fn(),
        }}
        onClose={vi.fn()}
        onMatched={vi.fn()}
        onNotify={vi.fn()}
      />
    );

    const removeButton = await screen.findByRole('button', { name: 'Remove from List' });
    const actionsRow = removeButton.parentElement;
    expect(actionsRow?.className).toContain('roomy:grid-flow-col');
    expect(actionsRow?.className).not.toContain('roomy:grid-cols-2');
  });
});
