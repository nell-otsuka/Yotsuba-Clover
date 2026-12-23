import { EpisodeList } from '../../components/media/EpisodeList';
import { MediaItem } from '../../types';
import { isEpisodeDownloading, listSeasonDownloads } from '../../utils/downloads';
import { SeasonGroup } from '../../utils/seasons';

interface WatchEpisodeSidebarProps {
  item: MediaItem;
  seasonGroups: SeasonGroup[];
  browsingSeason: number;
  playingSeason: number;
  playingEpisode: number;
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
  isAdmin,
  onSelectBrowsingSeason,
  onSelectEpisode,
  onOpenReleases,
}: WatchEpisodeSidebarProps) {
  const browsingGroup =
    seasonGroups.find((g) => g.seasonNum === browsingSeason) || seasonGroups[0];

  if (!browsingGroup) return null;

  const running = listSeasonDownloads(item.downloads, browsingGroup.seasonNum);

  return (
    <EpisodeList
      item={item}
      seasonGroups={seasonGroups}
      activeSeason={browsingGroup.seasonNum}
      density="compact"
      playingSeason={playingSeason}
      playingEpisode={playingEpisode}
      showResumeBadge={false}
      showSeasonCounts={false}
      showSingleSeasonHeading={false}
      onSelectSeason={onSelectBrowsingSeason}
      isEpisodeInteractive={(ep, epDownloading) =>
        ep.downloaded || (isAdmin && !epDownloading)
      }
      onSelectEpisode={(ep, seasonNum) => {
        if (ep.downloaded) {
          onSelectEpisode(ep.number, seasonNum);
        } else if (isAdmin && !isEpisodeDownloading(running, ep.number)) {
          onOpenReleases(item, seasonNum);
        }
      }}
    />
  );
}
