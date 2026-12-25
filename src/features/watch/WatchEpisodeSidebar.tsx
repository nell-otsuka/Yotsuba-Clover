import { EpisodeList } from '../../components/media/EpisodeList';
import { MediaItem } from '../../types';
import { useFeatures } from '../../hooks/useFeatures';
import { isEpisodeDownloading, listSeasonDownloads } from '../../utils/downloads';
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
  onOpenReleases: (item: MediaItem, seasonNum: number) => void;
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

  const running = listSeasonDownloads(item.downloads, browsingGroup.seasonNum);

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
      isEpisodeInteractive={(ep, epDownloading) => ep.downloaded || (canDownload && !epDownloading)}
      onSelectEpisode={(ep, seasonNum) => {
        if (ep.downloaded) {
          onSelectEpisode(ep.number, seasonNum);
        } else if (canDownload && !isEpisodeDownloading(running, ep.number)) {
          onOpenReleases(item, seasonNum);
        }
      }}
    />
  );
}
