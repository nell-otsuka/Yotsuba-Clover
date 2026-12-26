import { EpisodeList } from '../../components/media/EpisodeList';
import { MediaItem } from '../../types';
import { useFeatures } from '../../hooks/useFeatures';
import { SeasonGroup } from '../../utils/seasons';

interface WatchEpisodeSidebarProps {
  item: MediaItem;
  seasonGroups: SeasonGroup[];
  browsingSeason: number;
  playingSeason: number;
  playingEpisode: number;
  playingPct?: number;
  isAdmin: boolean;
  onSelectBrowsingSeason: (seasonNum: number) => void;
  onSelectEpisode: (epNum: number, seasonNum: number) => void;
  onOpenReleases: (item: MediaItem, seasonNum: number, epNumber: number) => void;
}

export function WatchEpisodeSidebar({
  item,
  seasonGroups,
  browsingSeason,
  playingSeason,
  playingEpisode,
  playingPct,
  isAdmin,
  onSelectBrowsingSeason,
  onSelectEpisode,
  onOpenReleases,
}: WatchEpisodeSidebarProps) {
  const features = useFeatures();
  const canDownload = isAdmin && features.canDownload(item.format);
  const browsingGroup = seasonGroups.find((g) => g.seasonNum === browsingSeason) || seasonGroups[0];

  if (!browsingGroup) return null;

  return (
    <EpisodeList
      item={item}
      seasonGroups={seasonGroups}
      activeSeason={browsingGroup.seasonNum}
      layout="rows"
      playingSeason={playingSeason}
      playingEpisode={playingEpisode}
      playingPct={playingPct}
      onSelectSeason={onSelectBrowsingSeason}
      onSelectEpisode={(ep, seasonNum) => onSelectEpisode(ep.number, seasonNum)}
      onPickRelease={
        canDownload
          ? (seasonNum, epNumber) => onOpenReleases(item, seasonNum, epNumber)
          : undefined
      }
    />
  );
}
