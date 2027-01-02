import { Download, ExternalLink, Info, Play, RotateCcw, Square, Subtitles, Trash2 } from 'lucide-react';
import type { MarkChoice } from '../../api/libraryApi';
import type { EpisodeItem, MediaItem } from '../../types';
import { formatGB, nameSeason } from '../../utils/downloads';
import type { Features } from '../../utils/features';
import { formatSeason, isExtraSpecial } from '../../utils/format';
import { toSeasonItem } from '../../utils/seasonItem';
import type { SeasonGroup } from '../../utils/seasons';
import { computeDetailMarks, listDeletableSeasons, listSeen, sumSize } from '../../utils/seasons';
import { formatWatchLabel, isSeen } from '../../utils/watchAction';
import type { MenuAction } from '../ui/ActionMenu';
import type { EpisodeMenuOptions, SeasonMenuOptions } from '../ui/MediaMenuContext';
import { listEpisodeMarks, MARK_NOT_WATCHED, MARK_WATCHED } from './markActions';
import type { TitleMenuEnv } from './titleMenuActions';

const describeSize = (sizeGB?: number) => (sizeGB ? ` (${formatGB(sizeGB)})` : '');

function pushSeasonPlayActions(
  actions: MenuAction[],
  item: MediaItem,
  group: SeasonGroup,
  seasonItem: MediaItem,
  env: TitleMenuEnv
): void {
  if (group.downloadedCount <= 0) return;
  const season = group.seasonNum;
  const firstPlayable = group.episodes.find((ep) => ep.downloaded);
  const playSeason = (inMpv: boolean) => {
    if (isSeen(seasonItem)) env.onRewatch(item, season, inMpv);
    else env.onWatchEpisode(item, seasonItem.resumeEpisode ?? firstPlayable?.number, season, inMpv);
  };
  actions.push({
    label: formatWatchLabel(seasonItem),
    icon: isSeen(seasonItem) ? RotateCcw : Play,
    onSelect: () => playSeason(false),
  });
  if (env.hasExternalPlayers) {
    actions.push({ label: 'Open in MPV', icon: ExternalLink, onSelect: () => playSeason(true) });
  }
}

function pushSeasonAdminActions(
  actions: MenuAction[],
  item: MediaItem,
  group: SeasonGroup,
  seasonItem: MediaItem,
  env: TitleMenuEnv,
  features: Features
): void {
  if (!env.isAdmin) return;
  const season = group.seasonNum;
  if (features.canDownload(item.format) && item.tmdbId > 0 && seasonItem.releaseStatus !== 'Upcoming') {
    actions.push({ label: 'Pick Release', icon: Download, onSelect: () => env.onOpenReleases(item, season) });
  }
  if (group.downloadedCount > 0) {
    actions.push({ label: 'Manage Subtitles', icon: Subtitles, onSelect: () => env.onFetchSubtitles(item, season) });
  }
  const deletable = listDeletableSeasons([group], item.downloads).some((g) => g.seasonNum === season);
  if (features.canDelete(item.format) && deletable) {
    actions.push({
      label: `Delete ${nameSeason(item, season)}${describeSize(sumSize(group.episodes))}`,
      icon: Trash2,
      isDangerous: true,
      onSelect: () => env.onDeleteSeason(item, season),
    });
  }
}

export function buildSeasonContextActions(
  item: MediaItem,
  group: SeasonGroup,
  env: TitleMenuEnv,
  features: Features,
  options: SeasonMenuOptions
): MenuAction[] {
  const actions: MenuAction[] = [];
  const season = group.seasonNum;
  const seasonItem = toSeasonItem(item, group);
  pushSeasonPlayActions(actions, item, group, seasonItem, env);
  actions.push({ label: `Open ${formatSeason(season)}`, icon: Info, onSelect: () => options.onOpenSeason(season) });
  const marks = computeDetailMarks(item, group, false);
  if (marks.canMark) actions.push({ ...MARK_WATCHED, onSelect: () => env.onMark(item, { watched: true, season }) });
  if (marks.canUnmark) actions.push({ ...MARK_NOT_WATCHED, onSelect: () => env.onMark(item, { watched: false, season }) });
  if (seasonItem.rewatch) {
    actions.push({ label: 'Stop Rewatch', icon: Square, onSelect: () => env.onStopRewatch(item) });
  } else if (listSeen([group]).seasons.includes(season) && !isSeen(seasonItem)) {
    actions.push({ label: 'Rewatch', icon: RotateCcw, onSelect: () => env.onRewatch(item, season) });
  }
  pushSeasonAdminActions(actions, item, group, seasonItem, env, features);
  return actions;
}

function canReplaceEpisode(item: MediaItem, ep: EpisodeItem, env: TitleMenuEnv, features: Features): boolean {
  return Boolean(ep.downloaded) && env.isAdmin && features.canDownload(item.format) && item.tmdbId > 0;
}

export function buildEpisodeContextActions(
  item: MediaItem,
  ep: EpisodeItem,
  earlier: EpisodeItem[],
  env: TitleMenuEnv,
  features: Features,
  options: EpisodeMenuOptions
): MenuAction[] {
  if (ep.unlisted) return [];
  const actions: MenuAction[] = [];
  const season = ep.season ?? 1;
  if (ep.downloaded && !options.isPlaying) {
    actions.push({
      label: isExtraSpecial(item, season, ep.number) ? 'Play Special' : 'Play Episode',
      icon: Play,
      onSelect: () => options.onSelectEpisode(ep, season),
    });
    if (env.hasExternalPlayers) {
      actions.push({
        label: 'Open in MPV',
        icon: ExternalLink,
        onSelect: () => env.onWatchEpisode(item, ep.number, season, true),
      });
    }
  }
  if (ep.downloaded) {
    const onMark = options.onMark ?? ((choice: MarkChoice) => env.onMark(item, choice));
    actions.push(...listEpisodeMarks(ep, earlier, onMark));
  }
  if (options.canPick || canReplaceEpisode(item, ep, env, features)) {
    const pick = () =>
      options.onPickRelease ? options.onPickRelease(season, ep.number) : env.onOpenReleases(item, season, ep.number);
    actions.push({ label: 'Pick Release', icon: Download, onSelect: pick });
  }
  if (ep.downloaded && env.isAdmin) {
    actions.push({
      label: 'Manage Subtitles',
      icon: Subtitles,
      onSelect: () => env.onFetchSubtitles(item, season, ep.number),
    });
  }
  return actions;
}
