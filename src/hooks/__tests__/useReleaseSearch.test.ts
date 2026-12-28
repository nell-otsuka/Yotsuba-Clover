import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadsApi } from '../../api/downloadsApi';
import { createItem } from '../../utils/__tests__/fixtures';
import { useReleaseSearch } from '../useReleaseSearch';

describe('useReleaseSearch', () => {
  afterEach(() => vi.restoreAllMocks());

  it('says which folder the title is in, and searches again when that changes', () => {
    const search = vi.spyOn(downloadsApi, 'searchReleases').mockResolvedValue(undefined);
    const item = createItem({ folder: 'Sample Show (2023)' });
    const view = renderHook((props) => useReleaseSearch(props.item, 1), { initialProps: { item } });
    expect(search).toHaveBeenCalledTimes(1);
    expect(search.mock.calls[0][0]).toMatchObject({ folder: 'Sample Show (2023)' });

    view.rerender({ item: { ...item, folder: 'Sample Show' } });
    expect(search).toHaveBeenCalledTimes(2);
    expect(search.mock.calls[1][0]).toMatchObject({ folder: 'Sample Show' });
  });
});
