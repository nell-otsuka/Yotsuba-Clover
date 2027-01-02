import { createContext, useContext } from 'react';
import type { EpisodeItem, MediaItem } from '../../types';
import type { SeasonGroup } from '../../utils/seasons';
import type { ContextMenuPayload } from './ContextMenuHost';

export interface TitleMenuOptions {
  hideOpenDetails?: boolean;
  isContinueWatching?: boolean;
  subtitle?: string;
  releaseSeason?: number;
  allowToggleInCatalog?: boolean;
  onOpen?: (item: MediaItem) => void;
  onWatch?: (item: MediaItem) => void;
  onDownload?: (item: MediaItem) => void;
  onToggleInCatalog?: (item: MediaItem) => void;
  onLeaveContinueWatching?: (item: MediaItem) => void;
}

export interface SeasonMenuOptions {
  onOpenSeason: (season: number | 'all') => void;
}

export interface EpisodeMenuOptions {
  isPlaying: boolean;
  canPick: boolean;
  onSelectEpisode: (ep: EpisodeItem, seasonNum: number) => void;
  onPickRelease?: (seasonNum: number, epNumber: number) => void;
  onMark?: (choice: { watched: boolean; episodes?: { season: number; number: number }[] }) => void;
}

export interface MediaMenuResolver {
  getTitleActions: (item: MediaItem, options?: TitleMenuOptions) => ContextMenuPayload | null;
  getSeasonActions: (
    item: MediaItem,
    group: SeasonGroup,
    options: SeasonMenuOptions
  ) => ContextMenuPayload | null;
  getEpisodeActions: (
    item: MediaItem,
    ep: EpisodeItem,
    earlier: EpisodeItem[],
    options: EpisodeMenuOptions
  ) => ContextMenuPayload | null;
}

export const MediaMenuContext = createContext<MediaMenuResolver | null>(null);

export function useMediaMenu(): MediaMenuResolver | null {
  return useContext(MediaMenuContext);
}
