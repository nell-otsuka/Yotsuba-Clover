import type { MarkChoice } from '../../api/libraryApi';
import { CardRowSkeleton } from '../../components/ui/CardRowSkeleton';
import type { MediaItem } from '../../types';
import type { SeasonGroup } from '../../utils/seasons';
import type { DetailSeasonContext } from './detailHelpers';
import { SeasonEpisodesPanel } from './SeasonEpisodesPanel';
import { SeasonRow } from './SeasonRow';

interface DetailEpisodesAreaProps {
  item: MediaItem;
  context: DetailSeasonContext;
  isAdmin: boolean;
  onOpenSeason: (item: MediaItem, season: number | 'all') => void;
  onWatchEpisode: (item: MediaItem, epNumber: number | undefined, seasonNumber: number) => void;
  onSetReleaseOrder: (inReleaseOrder: boolean) => void;
  onMark: (item: MediaItem, choice: MarkChoice) => void;
  onOpenReleases: (item: MediaItem, season?: number, episode?: number) => void;
}

export function DetailEpisodesArea({
  item,
  context,
  isAdmin,
  onOpenSeason,
  onWatchEpisode,
  onSetReleaseOrder,
  onMark,
  onOpenReleases,
}: DetailEpisodesAreaProps) {
  const specials = context.seasonGroups.find((g) => g.seasonNum === 0);
  const regular = context.seasonGroups.find((g) => g.seasonNum > 0);
  const panel = (own?: SeasonGroup) => (
    <SeasonEpisodesPanel
      key={`${item.id}:${own?.seasonNum ?? ''}`}
      item={item}
      heading={own && 'Specials'}
      seasonGroups={own ? [own] : context.seasonGroups}
      activeSeason={own?.seasonNum ?? context.activeSeason}
      showsAll={context.showsAll}
      isAdmin={isAdmin}
      onWatchEpisode={(it, episode, episodeSeason) => {
        // The player goes on in the order of the page it was opened from
        if (context.isDivided) onSetReleaseOrder(context.showsAll);
        onWatchEpisode(it, episode, episodeSeason);
      }}
      onMark={(choice) => onMark(item, choice)}
      onOpenReleases={onOpenReleases}
    />
  );
  return (
    <div className="col-span-full min-w-0 empty:hidden">
      {context.isLoading && !context.isMovie ? (
        <CardRowSkeleton
          title={context.hasCards ? 'Seasons' : 'Episodes'}
          kind={context.hasCards ? 'poster' : 'video'}
        />
      ) : context.isDivided && !context.seasonGroup && !context.showsAll ? (
        <SeasonRow
          item={item}
          seasonGroups={context.seasonGroups}
          onOpenSeason={(opened) => onOpenSeason(item, opened)}
        />
      ) : (
        <div className="flex flex-col gap-8">
          {panel()}
          {item.entryId && regular && specials && panel(specials)}
        </div>
      )}
    </div>
  );
}
