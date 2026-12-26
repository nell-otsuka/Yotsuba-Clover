import { Trash2 } from 'lucide-react';
import { EpisodeList } from '../../components/media/EpisodeList';
import { MediaItem } from '../../types';
import { useFeatures } from '../../hooks/useFeatures';
import { listSeasonDownloads } from '../../utils/downloads';
import { formatSeason } from '../../utils/format';
import { SeasonGroup } from '../../utils/seasons';

interface SeasonEpisodesPanelProps {
  item: MediaItem;
  seasonGroups: SeasonGroup[];
  activeSeason: number;
  showsAll: boolean;
  isAdmin: boolean;
  /** Missing on the page of a season. */
  onSelectSeason?: (season: number | 'all') => void;
  onWatchEpisode: (item: MediaItem, epNumber: number, seasonNum: number) => void;
  onDeleteSeason: (item: MediaItem, seasonNum: number) => void;
  onOpenReleases: (item: MediaItem, seasonNum: number, epNumber: number) => void;
}

export function SeasonEpisodesPanel({
  item,
  seasonGroups,
  activeSeason,
  showsAll,
  isAdmin,
  onSelectSeason,
  onWatchEpisode,
  onDeleteSeason,
  onOpenReleases,
}: SeasonEpisodesPanelProps) {
  const { canDelete, canDownload } = useFeatures();
  const currentGroup = seasonGroups.find((g) => g.seasonNum === activeSeason) || seasonGroups[0];

  if (!currentGroup) return null;

  const installedRegularSeasonCount = seasonGroups.filter(
    (g) => g.downloadedCount > 0 && g.seasonNum > 0
  ).length;
  const running = listSeasonDownloads(item.downloads, currentGroup.seasonNum);
  const canDeleteSeason =
    !showsAll &&
    isAdmin &&
    canDelete(item.format) &&
    installedRegularSeasonCount > (currentGroup.seasonNum > 0 ? 1 : 0) &&
    currentGroup.downloadedCount > 0 &&
    running.length === 0;

  return (
    <EpisodeList
      item={item}
      seasonGroups={seasonGroups}
      activeSeason={showsAll ? 'all' : currentGroup.seasonNum}
      layout="cards"
      onSelectSeason={onSelectSeason}
      onSelectEpisode={(ep, seasonNum) => onWatchEpisode(item, ep.number, seasonNum)}
      onPickRelease={
        isAdmin && canDownload(item.format)
          ? (seasonNum, epNumber) => onOpenReleases(item, seasonNum, epNumber)
          : undefined
      }
      headerActions={
        canDeleteSeason ? (
          <button
            type="button"
            onClick={() => onDeleteSeason(item, currentGroup.seasonNum)}
            title={`Delete ${formatSeason(currentGroup.seasonNum)}`}
            aria-label={`Delete ${formatSeason(currentGroup.seasonNum)}`}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-zinc-400 transition-colors hover:border-red-400/35 hover:bg-red-500/15 hover:text-red-200 pointer-coarse:h-10 pointer-coarse:w-10"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        ) : undefined
      }
    />
  );
}
