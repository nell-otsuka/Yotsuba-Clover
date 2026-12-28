import type { ReactNode } from 'react';
import { ArrowLeft, ExternalLink } from 'lucide-react';
import { ActionMenu } from '../../components/ui/ActionMenu';
import { Z_CLASS } from '../../components/ui/overlayClasses';
import type { EpisodeItem, MediaItem } from '../../types';
import { episodeTitle, formatEpisodeLabel, isMovieFormat } from '../../utils/format';
import { EpisodePager } from './EpisodePager';

export function WatchMoreMenu({
  visible,
  onOpenMpv,
}: {
  visible: boolean;
  onOpenMpv: () => void;
}) {
  if (!visible) return null;
  return (
    <ActionMenu
      ariaLabel="More actions"
      actions={[
        {
          label: 'Open in MPV',
          icon: ExternalLink,
          onSelect: onOpenMpv,
        },
      ]}
    />
  );
}

interface WatchHeaderProps {
  item: MediaItem;
  currentEpisode: EpisodeItem | undefined;
  hasEpisodes: boolean;
  prevEpObj: EpisodeItem | null;
  nextEpObj: EpisodeItem | null;
  onBackToDetail: () => void;
  onSelectEpisode: (epNum: number, seasonNum: number) => void;
  moreMenu: ReactNode;
}

export function WatchHeader({
  item,
  currentEpisode,
  hasEpisodes,
  prevEpObj,
  nextEpObj,
  onBackToDetail,
  onSelectEpisode,
  moreMenu,
}: WatchHeaderProps) {
  const showHeading = Boolean(currentEpisode || isMovieFormat(item.format));
  return (
    <div
      className={`app-chrome relative ${Z_CLASS.playerHeader} flex flex-wrap items-center justify-between gap-3`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <button
          type="button"
          onClick={onBackToDetail}
          className="glass-pill inline-flex h-9 shrink-0 items-center gap-2 rounded-xl px-3.5 text-xs font-medium text-zinc-200"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Details
        </button>
        {showHeading && (
          <h1 className="min-w-0 truncate font-display text-sm font-bold text-white sm:text-base">
            {currentEpisode ? episodeTitle(item, currentEpisode) : item.title}
          </h1>
        )}
      </div>

      <div className="flex items-center gap-2">
        {hasEpisodes && currentEpisode && (
          <EpisodePager
            episodeCode={formatEpisodeLabel(item, currentEpisode)}
            onPrevious={
              prevEpObj ? () => onSelectEpisode(prevEpObj.number, prevEpObj.season ?? 1) : undefined
            }
            onNext={
              nextEpObj ? () => onSelectEpisode(nextEpObj.number, nextEpObj.season ?? 1) : undefined
            }
          />
        )}
        {moreMenu}
      </div>
    </div>
  );
}
