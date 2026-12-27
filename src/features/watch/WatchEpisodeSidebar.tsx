import { EpisodeList } from '../../components/media/EpisodeList';
import type { MediaItem } from '../../types';
import { useFeatures } from '../../hooks/useFeatures';
import type { SeasonGroup } from '../../utils/seasons';

interface WatchEpisodeSidebarProps {
  item: MediaItem;
  seasonGroups: SeasonGroup[];
  browsingSeason: number | 'all';
  playingSeason: number;
  playingEpisode: number;
  playingPct?: number;
  isAdmin: boolean;
  onSelectBrowsingSeason: (season: number | 'all') => void;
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

  return (
    <EpisodeList
      item={item}
      seasonGroups={seasonGroups}
      activeSeason={browsingSeason}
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
