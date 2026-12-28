import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { NO_ANSWER } from '../api/client';
import { downloadsApi } from '../api/downloadsApi';
import { libraryApi } from '../api/libraryApi';
import type { MediaItem } from '../types';
import { nameSeason } from '../utils/downloads';
import { isMovieFormat } from '../utils/format';
import { areAllSeen, NO_RESUME_POINT } from '../utils/watchProgress';
import type { NotifyFn } from './useToasts';

const CUSTOM_ARTWORK_PATH = '/api/library/custom-artwork/';

export function buildDeletedTitlePatch(
  item: MediaItem,
  response: { poster?: string; backdrop?: string; artworkBytes?: number }
): Partial<MediaItem> {
  return {
    poster: response.poster || item.poster,
    backdrop: response.backdrop || item.backdrop,
    jellyfinId: undefined,
    watched: undefined,
    ...NO_RESUME_POINT,
    nextMissing: undefined,
    lastPlayedAt: undefined,
    installedEpisodes: undefined,
    libraryStatus: 'saved',
    inWatchlist: true,
    sizeGB: 0,
    artworkBytes: response.artworkBytes ?? item.artworkBytes,
    episodes: item.episodes?.map((ep) => ({ ...ep, downloaded: false })),
  };
}

export function buildRemovedCatalogPatch(item: MediaItem): {
  patch: Partial<MediaItem>;
  clearedArtwork: boolean;
} {
  const clearPoster = (item.poster || '').includes(CUSTOM_ARTWORK_PATH);
  const clearBackdrop = (item.backdrop || '').includes(CUSTOM_ARTWORK_PATH);
  return {
    patch: {
      inWatchlist: false,
      libraryStatus: 'discover',
      artworkBytes: 0,
      ...(clearPoster ? { poster: '' } : {}),
      ...(clearBackdrop ? { backdrop: '' } : {}),
    },
    clearedArtwork: clearPoster || clearBackdrop,
  };
}

type ItemMutatedFn = (
  target: { id: string; tmdbId: number; mediaType: 'movie' | 'tv' },
  patch: Partial<MediaItem>
) => void;

interface LibraryActionsOptions {
  isAdmin: boolean;
  inFlightCatalogRef: MutableRefObject<Set<string>>;
  onItemMutatedRef: MutableRefObject<ItemMutatedFn | undefined>;
  onRefreshSystemRef: MutableRefObject<(() => void) | undefined>;
  setItems: Dispatch<SetStateAction<MediaItem[]>>;
  patchItem: (item: MediaItem, patch: Partial<MediaItem>) => void;
  refreshLibrary: () => Promise<MediaItem[] | null>;
  loadItemDetail: (item: MediaItem) => Promise<Partial<MediaItem> | null>;
  scheduleTimer: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  notify: NotifyFn;
}

async function addItemToCatalog(
  item: MediaItem,
  mediaType: 'movie' | 'tv',
  setItems: Dispatch<SetStateAction<MediaItem[]>>,
  onItemMutatedRef: MutableRefObject<ItemMutatedFn | undefined>
) {
  const { item: saved } = await libraryApi.addToCatalog(item);
  const mergedSaved: MediaItem = {
    ...item,
    ...saved,
    inWatchlist: true,
    libraryStatus: 'saved',
    episodes: item.episodes,
    cast: item.cast.length > 0 ? item.cast : saved.cast,
  };
  setItems((prev) =>
    prev.some((m) => m.id === mergedSaved.id)
      ? prev.map((m) => (m.id === mergedSaved.id ? mergedSaved : m))
      : [...prev, mergedSaved]
  );
  onItemMutatedRef.current?.(
    { id: item.id, tmdbId: item.tmdbId, mediaType },
    { inWatchlist: true, libraryStatus: 'saved' }
  );
}

async function removeItemFromCatalog(
  item: MediaItem,
  mediaType: 'movie' | 'tv',
  setItems: Dispatch<SetStateAction<MediaItem[]>>,
  onItemMutatedRef: MutableRefObject<ItemMutatedFn | undefined>,
  loadItemDetail: (item: MediaItem) => Promise<Partial<MediaItem> | null>
) {
  await libraryApi.removeFromCatalog(item.id);
  setItems((prev) => prev.filter((m) => !(m.id === item.id && m.libraryStatus === 'saved')));
  const { patch, clearedArtwork } = buildRemovedCatalogPatch(item);
  onItemMutatedRef.current?.({ id: item.id, tmdbId: item.tmdbId, mediaType }, patch);
  if (clearedArtwork) void loadItemDetail({ ...item, ...patch });
}

async function performCatalogToggle(
  item: MediaItem,
  opts: Pick<
    LibraryActionsOptions,
    'inFlightCatalogRef' | 'onItemMutatedRef' | 'setItems' | 'loadItemDetail' | 'notify'
  >
) {
  if (opts.inFlightCatalogRef.current.has(item.id)) return;
  opts.inFlightCatalogRef.current.add(item.id);
  const nextInCatalog = !item.inWatchlist;
  const mediaType: 'movie' | 'tv' = isMovieFormat(item.format) ? 'movie' : 'tv';
  // The button answers right away, and goes back if the server says no
  const showInCatalog = (inWatchlist: boolean) => {
    opts.setItems((prev) => prev.map((m) => (m.id === item.id ? { ...m, inWatchlist } : m)));
    opts.onItemMutatedRef.current?.({ id: item.id, tmdbId: item.tmdbId, mediaType }, { inWatchlist });
  };
  showInCatalog(nextInCatalog);
  try {
    if (nextInCatalog) await addItemToCatalog(item, mediaType, opts.setItems, opts.onItemMutatedRef);
    else {
      await removeItemFromCatalog(
        item,
        mediaType,
        opts.setItems,
        opts.onItemMutatedRef,
        opts.loadItemDetail
      );
    }
    opts.notify(nextInCatalog ? 'Added to Library' : 'Removed from Library', item.title, 'success');
  } catch (err) {
    showInCatalog(!nextInCatalog);
    opts.notify(
      nextInCatalog ? 'Could Not Add to Library' : 'Could Not Remove from Library',
      err instanceof Error ? err.message : NO_ANSWER,
      'warning'
    );
  } finally {
    opts.inFlightCatalogRef.current.delete(item.id);
  }
}

export function useLibraryActions(opts: LibraryActionsOptions) {
  const { isAdmin, onRefreshSystemRef, patchItem, refreshLibrary, scheduleTimer, notify } = opts;

  const rollbackDelete = (item: MediaItem, title: string, err: unknown) => {
    patchItem(item, item);
    void refreshLibrary();
    notify(title, err instanceof Error ? err.message : NO_ANSWER, 'warning');
  };

  const deleteSeason = (item: MediaItem, seasonNum: number) => {
    if (!isAdmin) return;
    const episodes = item.episodes?.map((ep) =>
      (ep.season ?? 1) === seasonNum ? { ...ep, downloaded: false } : ep
    );
    patchItem(item, {
      episodes,
      watched: episodes && areAllSeen(episodes),
      ...((item.resumeSeason ?? 1) === seasonNum ? NO_RESUME_POINT : {}),
    });
    void downloadsApi
      .deleteFiles(item, seasonNum)
      .then(() => {
        notify(`${nameSeason(item, seasonNum)} Deleted`, item.title, 'success');
        onRefreshSystemRef.current?.();
        scheduleTimer(() => void refreshLibrary(), 2500);
      })
      .catch((err) => rollbackDelete(item, 'Could Not Delete Season', err));
  };

  const deleteTitle = (item: MediaItem) => {
    if (!isAdmin) return;
    // Deleting takes a while, so the page answers right away and goes back if it fails
    patchItem(item, buildDeletedTitlePatch(item, {}));
    void downloadsApi
      .deleteFiles(item)
      .then((response) => {
        patchItem(item, buildDeletedTitlePatch(item, response));
        notify('Files Deleted', `${item.title} stays in your library`, 'success');
        onRefreshSystemRef.current?.();
        for (const delay of [2500, 7000]) {
          scheduleTimer(() => {
            onRefreshSystemRef.current?.();
            void refreshLibrary();
          }, delay);
        }
      })
      .catch((err) => rollbackDelete(item, 'Could Not Delete Files', err));
  };

  const toggleInCatalog = (item: MediaItem) => performCatalogToggle(item, opts);

  return { deleteSeason, deleteTitle, toggleInCatalog };
}
