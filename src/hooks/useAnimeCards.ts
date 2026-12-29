import { useState } from 'react';
import { discoverApi } from '../api/arrApi';
import { libraryApi } from '../api/libraryApi';
import type { MediaItem } from '../types';
import { findTitle, readTitleKey } from '../utils/animeCards';
import { buildHydratedDiscoverItem } from './useAppDetailHydration';
import type { NotifyFn } from './useToasts';

/** The title of an AniList entry. The server looks for it when the list of ids does not have it. */
export async function findTitleKey({ anilist }: MediaItem): Promise<string | null> {
  if (!anilist) return null;
  return anilist.titleKey ?? (await discoverApi.findAnimeTitle(anilist.id)).titleKey;
}

async function loadTitle(key: string, items: MediaItem[]): Promise<MediaItem> {
  const own = findTitle(items, key);
  if (own) return own;
  const { mediaType, tmdbId, itemId } = readTitleKey(key);
  return buildHydratedDiscoverItem(itemId, tmdbId, await libraryApi.getTmdbDetail(mediaType, tmdbId));
}

interface CardActions {
  onOpenItem: (item: MediaItem) => void;
  onWatchItem: (item: MediaItem) => void;
  onDownload: (item: MediaItem) => void;
  onToggleInCatalog: (item: MediaItem) => Promise<void> | void;
}

/** What the buttons of a card do. Those of an AniList entry act on the title it belongs to. */
export function useAnimeCards(items: MediaItem[], actions: CardActions, notify: NotifyFn) {
  const [changing, setChanging] = useState<ReadonlySet<string>>(new Set());

  const onTitle = async (card: MediaItem, action: (title: MediaItem) => Promise<void> | void) => {
    if (!card.anilist) return action(card);
    try {
      const key = await findTitleKey(card);
      if (key) await action(await loadTitle(key, items));
      else notify('This Anime Cannot Be Added Yet', 'TMDB does not know it yet', 'warning');
    } catch {
      notify('Could Not Load This Title', 'Try again in a moment', 'warning');
    }
  };

  const toggle = async (card: MediaItem) => {
    if (changing.has(card.id)) return;
    setChanging((prev) => new Set(prev).add(card.id));
    await onTitle(card, actions.onToggleInCatalog);
    setChanging((prev) => new Set([...prev].filter((id) => id !== card.id)));
  };

  const isInstalled = ({ anilist }: MediaItem) =>
    Boolean(anilist?.titleKey && findTitle(items, anilist.titleKey)?.libraryStatus === 'ready');

  return {
    /** The button answers right away, also while the title is still being looked up. */
    show: (card: MediaItem): MediaItem =>
      card.anilist && changing.has(card.id) ? { ...card, inWatchlist: !card.inWatchlist } : card,
    onWatch: (card: MediaItem) => void onTitle(card, actions.onWatchItem),
    // The page has the seasons, so nobody downloads the wrong one
    onDownload: (card: MediaItem) =>
      card.anilist?.isShared || (card.entryId && !card.tmdbId) ? actions.onOpenItem(card) : void onTitle(card, actions.onDownload),
    canToggle: (card: MediaItem) => !(card.anilist?.isShared && isInstalled(card)),
    onToggle: (card: MediaItem) => void toggle(card),
  };
}
