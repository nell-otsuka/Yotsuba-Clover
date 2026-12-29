import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiscoverBrowseResponse } from '../../api/arrApi';
import { createItem } from '../../utils/__tests__/fixtures';
import type { DiscoverQuery } from '../../utils/routes';
import { DEFAULT_DISCOVER_QUERY } from '../../utils/routes';
import { browseDiscover } from '../useDiscoverSearch';
import { useDiscoverState } from '../useDiscoverState';
import { createDeferred } from './watchFixtures';

vi.mock('../useDiscoverSearch', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  browseDiscover: vi.fn(),
}));

const browse = vi.mocked(browseDiscover);
const answer = (totalPages: number, tmdbId = 1): DiscoverBrowseResponse => ({
  items: [createItem({ tmdbId, libraryStatus: 'discover' })],
  page: 1,
  totalPages,
});

function renderDiscover(query: Partial<DiscoverQuery>) {
  const onQueryChange = vi.fn();
  const items: never[] = [];
  const view = renderHook(
    (props: Partial<DiscoverQuery>) =>
      useDiscoverState({
        query: { ...DEFAULT_DISCOVER_QUERY, ...props },
        categories: ['anime', 'movies', 'tv'],
        onQueryChange,
        items,
        downloads: items,
        aniListConnected: false,
      }),
    { initialProps: query }
  );
  return { ...view, onQueryChange };
}

describe('useDiscoverState', () => {
  beforeEach(() => {
    browse.mockReset();
  });

  it('keeps page 5 when going back to it from a search with one page', async () => {
    browse.mockResolvedValue(answer(1));
    const { result, rerender, onQueryChange } = renderDiscover({ q: 'fox' });
    await waitFor(() => expect(result.current.loading).toBe(false));

    const back = createDeferred<DiscoverBrowseResponse>();
    browse.mockReturnValue(back.promise);
    rerender({ q: '', page: 5 });
    expect(result.current).toMatchObject({ loading: true, effectivePage: 5 });
    await act(async () => back.resolve(answer(9)));
    expect(result.current).toMatchObject({ loading: false, effectivePage: 5, effectiveTotalPages: 9 });
    expect(onQueryChange).not.toHaveBeenCalled();
  });

  it('goes to the last page when there are fewer than the address says', async () => {
    browse.mockResolvedValue(answer(3));
    const { onQueryChange } = renderDiscover({ page: 8 });
    await waitFor(() => expect(onQueryChange).toHaveBeenCalledWith(expect.objectContaining({ page: 3 })));
  });

  it('shows only the answer to what is asked now', async () => {
    const slow = createDeferred<DiscoverBrowseResponse>();
    browse.mockReturnValueOnce(slow.promise).mockResolvedValue(answer(1, 2));
    const { result, rerender } = renderDiscover({ q: 'fo' });
    rerender({ q: 'fox' });
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => slow.resolve(answer(4, 1)));
    expect(result.current.visible.map((item) => item.tmdbId)).toEqual([2]);
  });

  it('does not show an old error while it asks again', async () => {
    browse.mockRejectedValueOnce(new Error('No answer')).mockReturnValue(new Promise(() => {}));
    const { result, rerender } = renderDiscover({});
    await waitFor(() => expect(result.current.loadFailed).toBe(true));
    rerender({ library: 'in-library' });
    rerender({});
    expect(result.current).toMatchObject({ loading: true, loadFailed: false });
  });

  it('opens the first tab of the server when the address has none', async () => {
    browse.mockResolvedValue(answer(1));
    const { result, onQueryChange } = renderDiscover({});
    expect(result.current.query.tab).toBe('anime');
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(browse).toHaveBeenCalledWith(expect.objectContaining({ tab: 'anime', sort: 'popular' }));
    act(() => result.current.handlers.onPageChange(2));
    expect(onQueryChange).toHaveBeenCalledWith(expect.objectContaining({ tab: 'anime', page: 2 }));
  });

  it('searches half a second after the last letter, and right away on Enter', () => {
    vi.useFakeTimers();
    try {
      browse.mockReturnValue(new Promise(() => {}));
      const { result, onQueryChange } = renderDiscover({});
      act(() => result.current.setInputValue('fo'));
      act(() => void vi.advanceTimersByTime(2000));
      expect(onQueryChange).not.toHaveBeenCalled();
      act(() => result.current.onSearch());
      expect(onQueryChange).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'fo' }));
      onQueryChange.mockClear();
      act(() => result.current.setInputValue('fox'));
      act(() => void vi.advanceTimersByTime(499));
      expect(onQueryChange).not.toHaveBeenCalled();
      act(() => void vi.advanceTimersByTime(1));
      expect(onQueryChange).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'fox' }));
      onQueryChange.mockClear();
      act(() => result.current.setInputValue('狐火'));
      act(() => void vi.advanceTimersByTime(500));
      expect(onQueryChange).toHaveBeenLastCalledWith(expect.objectContaining({ q: '狐火' }));
    } finally {
      vi.useRealTimers();
    }
  });

  it('stays on the page after an error and tries again', async () => {
    browse.mockRejectedValueOnce(new Error('No answer')).mockResolvedValue(answer(9));
    const { result, onQueryChange } = renderDiscover({ page: 5 });
    await waitFor(() => expect(result.current.loadFailed).toBe(true));
    expect(onQueryChange).not.toHaveBeenCalled();
    act(() => result.current.onRetry());
    expect(result.current).toMatchObject({ loading: true, loadFailed: false });
    await waitFor(() => expect(result.current.visible).toHaveLength(1));
  });
});
