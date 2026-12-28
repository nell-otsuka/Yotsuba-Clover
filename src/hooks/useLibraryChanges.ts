import { useState } from 'react';
import { settingsApi } from '../api/settingsApi';
import type { GeneralSettings, MediaLibrary } from '../api/settingsApi';
import { errorText } from '../utils/apiError';
import type { Collection } from '../utils/collections';
import { createCollectionId, EMPTY_COLLECTION } from '../utils/collections';
import { findDownloadFolder } from '../utils/downloadFolder';
import { useCollectionSources } from './useCollectionSources';

interface UseLibraryChangesArgs {
  /** The pages of the sidebar when the host did not change them. */
  usual: Collection[];
  onUpdate: (patch: Partial<GeneralSettings>) => Promise<boolean>;
  onChanged: () => Promise<void>;
}

/** Creates, changes and removes libraries of Jellyfin. */
export function useLibraryChanges({ usual, onUpdate, onChanged }: UseLibraryChangesArgs) {
  const { sources, load } = useCollectionSources();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  /** Before a library is shown. Folders of the download apps can have changed since the last time. */
  const prepare = () => {
    setError('');
    load();
  };

  /** Returns whether it worked. */
  const run = async (work: () => Promise<unknown>): Promise<boolean> => {
    setSaving(true);
    setError('');
    try {
      await work();
      await onChanged();
      return true;
    } catch (err) {
      setError(errorText(err, 'Not saved'));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const addToSidebar = async (libraryId: string, { name, folders }: Omit<MediaLibrary, 'id'>) => {
    // Another device can have changed them since this page was opened
    const collections = (await settingsApi.getGeneral()).collections ?? usual;
    const page = {
      ...EMPTY_COLLECTION,
      id: createCollectionId(
        name,
        collections.map((c) => c.id)
      ),
      name: name.slice(0, 40),
      libraries: [libraryId],
      movieFolder: findDownloadFolder(sources?.movieFolders, folders),
      seriesFolder: findDownloadFolder(sources?.seriesFolders, folders),
    };
    await onUpdate({ collections: [...collections, page] });
  };

  const save = ({ id, ...library }: MediaLibrary, inSidebar: boolean) =>
    run(async () => {
      if (id) return settingsApi.updateLibrary(id, library);
      const created = await settingsApi.createLibrary(library);
      if (inSidebar) await addToSidebar(created.id, library);
    });
  const remove = (id: string) => run(() => settingsApi.removeLibrary(id));

  return { sources, saving, error, prepare, save, remove };
}
