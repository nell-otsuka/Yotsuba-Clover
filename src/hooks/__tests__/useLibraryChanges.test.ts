import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { settingsApi } from '../../api/settingsApi';
import type { GeneralSettings, MediaLibrary } from '../../api/settingsApi';
import { EMPTY_COLLECTION } from '../../utils/collections';
import { useLibraryChanges } from '../useLibraryChanges';

const usual = [{ ...EMPTY_COLLECTION, id: 'anime', name: 'Anime' }];
const library: MediaLibrary = { id: '', name: 'Shows', type: 'tv', use: 'normal', folders: ['/media/shows/'] };

function setup() {
  const onUpdate = vi.fn().mockResolvedValue(true);
  const onChanged = vi.fn().mockResolvedValue(undefined);
  return { onUpdate, onChanged, ...renderHook(() => useLibraryChanges({ usual, onUpdate, onChanged })) };
}

afterEach(() => vi.restoreAllMocks());

describe('useLibraryChanges', () => {
  it('makes a page with the matching download folder for a new library', async () => {
    vi.spyOn(settingsApi, 'getCollectionChoices').mockResolvedValue({
      boxSets: [],
      movieFolders: [],
      seriesFolders: ['/media/shows'],
    });
    vi.spyOn(settingsApi, 'createLibrary').mockResolvedValue({ id: 'lib-1' });
    vi.spyOn(settingsApi, 'getGeneral').mockResolvedValue({ collections: null } as GeneralSettings);
    const { result, onUpdate, onChanged } = setup();
    await act(async () => result.current.prepare());
    await act(async () => expect(await result.current.save(library, true)).toBe(true));
    const [{ collections }] = onUpdate.mock.calls[0];
    expect(collections).toHaveLength(2);
    expect(collections[1]).toMatchObject({ name: 'Shows', libraries: ['lib-1'], seriesFolder: '/media/shows' });
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('says what is wrong when a library cannot be saved', async () => {
    vi.spyOn(settingsApi, 'updateLibrary').mockRejectedValue(new Error('Jellyfin does not answer'));
    const { result, onUpdate, onChanged } = setup();
    await act(async () =>
      expect(await result.current.save({ ...library, id: 'lib-1' }, false)).toBe(false)
    );
    expect(result.current.error).toBe('Jellyfin does not answer');
    expect(result.current.saving).toBe(false);
    expect(onUpdate).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
  });
});
