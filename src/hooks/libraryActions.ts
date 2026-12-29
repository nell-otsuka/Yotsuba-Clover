import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { NO_ANSWER } from '../api/client';
import { downloadsApi } from '../api/downloadsApi';
import { libraryApi } from '../api/libraryApi';
import type { MediaItem } from '../types';
import { nameSeason } from '../utils/downloads';
import { isMovieFormat, mediaTypeOf } from '../utils/format';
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
  target: Pick<MediaItem, 'id' | 'entryId' | 'tmdbId' | 'format'>,
  patch: Partial<MediaItem>
) => void;

interface LibraryActionsOptions {
  isAdmin: boolean;
  /** Goes up with every other account, whose library an older answer must not touch. */
  sessionSeqRef: MutableRefObject<number>;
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

interface CatalogToggleOptions
  extends Pick<
    LibraryActionsOptions,
    'inFlightCatalogRef' | 'onItemMutatedRef' | 'setItems' | 'loadItemDetail' | 'notify'
  > {
  isSameSession: () => boolean;
}

async function addItemToCatalog(
  item: MediaItem,
  { setItems, onItemMutatedRef, isSameSession }: CatalogToggleOptions
) {
  const { item: saved } = await libraryApi.addToCatalog(item);
  if (!isSameSession()) return;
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
  onItemMutatedRef.current?.(item, { inWatchlist: true, libraryStatus: 'saved' });
}

async function removeItemFromCatalog(
  item: MediaItem,
  { setItems, onItemMutatedRef, loadItemDetail, isSameSession }: CatalogToggleOptions
) {
  await libraryApi.removeFromCatalog(item.id, mediaTypeOf(item.format), item.tmdbId);
  if (!isSameSession()) return;
  setItems((prev) => prev.filter((m) => !(m.id === item.id && m.libraryStatus === 'saved')));
  const { patch, clearedArtwork } = buildRemovedCatalogPatch(item);
  onItemMutatedRef.current?.(item, patch);
  if (clearedArtwork) void loadItemDetail({ ...item, ...patch });
}

async function performCatalogToggle(item: MediaItem, opts: CatalogToggleOptions) {
  if (opts.inFlightCatalogRef.current.has(item.id)) return;
  opts.inFlightCatalogRef.current.add(item.id);
  const nextInCatalog = !item.inWatchlist;
  // The button answers right away, and goes back if the server says no
  const showInCatalog = (inWatchlist: boolean) => {
    opts.setItems((prev) => prev.map((m) => (m.id === item.id ? { ...m, inWatchlist } : m)));
    opts.onItemMutatedRef.current?.(item, { inWatchlist });
  };
  showInCatalog(nextInCatalog);
  try {
    await (nextInCatalog ? addItemToCatalog : removeItemFromCatalog)(item, opts);
    if (!opts.isSameSession()) return;
    opts.notify(nextInCatalog ? 'Added to Library' : 'Removed from Library', item.title, 'success');
  } catch (err) {
    if (!opts.isSameSession()) return;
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

export function buildLibraryActions(opts: LibraryActionsOptions) {
  const { isAdmin, sessionSeqRef, onRefreshSystemRef, patchItem, refreshLibrary, scheduleTimer, notify } = opts;

  const watchSession = () => {
    const session = sessionSeqRef.current;
    return () => session === sessionSeqRef.current;
  };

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
    const isSameSession = watchSession();
    void downloadsApi
      .deleteFiles(item, seasonNum)
      .then(() => {
        if (!isSameSession()) return;
        notify(`${nameSeason(item, seasonNum)} Deleted`, item.title, 'success');
        onRefreshSystemRef.current?.();
        scheduleTimer(() => void refreshLibrary(), 2500);
      })
      .catch((err) => isSameSession() && rollbackDelete(item, 'Could Not Delete Season', err));
  };

  /** Only the episodes of a card may go, so they have to be known. */
  const loadWhole = async (item: MediaItem): Promise<MediaItem> => {
    if (!(item.entryId || item.isRest) || isMovieFormat(item.format) || item.episodes) return item;
    return { ...item, ...(await opts.loadItemDetail(item)) };
  };

  const deleteTitle = (item: MediaItem) => {
    if (!isAdmin) return;
    // Deleting takes a while, so the page answers right away and goes back if it fails
    patchItem(item, buildDeletedTitlePatch(item, {}));
    const isSameSession = watchSession();
    void loadWhole(item)
      .then((whole) => downloadsApi.deleteFiles(whole))
      .then((response) => {
        if (!isSameSession()) return;
        patchItem(item, buildDeletedTitlePatch(item, response));
        notify('Files Deleted', item.isRest ? item.title : `${item.title} stays in your library`, 'success');
        onRefreshSystemRef.current?.();
        for (const delay of [2500, 7000]) {
          scheduleTimer(() => {
            onRefreshSystemRef.current?.();
            void refreshLibrary();
          }, delay);
        }
      })
      .catch((err) => isSameSession() && rollbackDelete(item, 'Could Not Delete Files', err));
  };

  const toggleInCatalog = (item: MediaItem) => 
    performCatalogToggle(item, { ...opts, isSameSession: watchSession() });

  return { deleteSeason, deleteTitle, toggleInCatalog };
}
