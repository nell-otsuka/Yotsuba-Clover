import type { MarkChoice } from '../../api/libraryApi';
import { EpisodeList } from '../../components/media/EpisodeList';
import type { MediaItem } from '../../types';
import { useFeatures } from '../../hooks/useFeatures';
import type { SeasonGroup } from '../../utils/seasons';

interface SeasonEpisodesPanelProps {
  item: MediaItem;
  heading?: string;
  seasonGroups: SeasonGroup[];
  activeSeason: number;
  showsAll: boolean;
  isAdmin: boolean;
  onWatchEpisode: (item: MediaItem, epNumber: number, seasonNum: number) => void;
  onMark: (choice: MarkChoice) => void;
  onOpenReleases: (item: MediaItem, seasonNum: number, epNumber: number) => void;
}

export function SeasonEpisodesPanel({
  item,
  heading,
  seasonGroups,
  activeSeason,
  showsAll,
  isAdmin,
  onWatchEpisode,
  onMark,
  onOpenReleases,
}: SeasonEpisodesPanelProps) {
  const { canDownload } = useFeatures();
  const currentGroup = seasonGroups.find((g) => g.seasonNum === activeSeason) || seasonGroups[0];

  if (!currentGroup) return null;

  return (
    <EpisodeList
      item={item}
      heading={heading}
      seasonGroups={seasonGroups}
      activeSeason={showsAll ? 'all' : currentGroup.seasonNum}
      layout="cards"
      onSelectEpisode={(ep, seasonNum) => onWatchEpisode(item, ep.number, seasonNum)}
      onPickRelease={
        isAdmin && canDownload(item.format)
          ? (seasonNum, epNumber) => onOpenReleases(item, seasonNum, epNumber)
          : undefined
      }
      onMark={onMark}
    />
  );
}
