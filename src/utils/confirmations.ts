import type { ConfirmRequest } from '../components/modals/ConfirmDialog';
import type { Download, MediaItem, SeasonChoice } from '../types';
import {
  describePart,
  formatGB,
  isInSeason,
  listSeasonDownloads,
  nameDownload,
  nameSeason,
} from './downloads';
import { isExtraSpecial, isMovieFormat, isSpecialSeason } from './format';

function describeSpace(sizeGB: number): string {
  return sizeGB >= 0.1 ? ` This frees ${formatGB(sizeGB)}.` : '';
}

/** What is on its way goes too. */
function describeRunning({ downloads }: MediaItem, season: SeasonChoice): string {
  return listSeasonDownloads(downloads, season).length > 0
    ? ' Running downloads are cancelled too.'
    : '';
}

export function deleteTitleRequest(item: MediaItem, onConfirm: () => void): ConfirmRequest {
  const what = isMovieFormat(item.format)
    ? `the movie file of ${item.title}`
    : `every installed episode of ${item.title}`;
  return {
    title: `Delete the Files of ${item.title}?`,
    message: `This deletes ${what}.${describeRunning(item, isMovieFormat(item.format) ? null : 'all')}${describeSpace(item.sizeGB ?? 0)} The title stays in your library.`,
    confirmLabel: 'Delete Files',
    onConfirm,
  };
}

export function deleteSeasonRequest(
  item: MediaItem,
  season: number,
  onConfirm: () => void
): ConfirmRequest {
  const episodes = (item.episodes ?? []).filter((e) => (e.season ?? 1) === season && e.downloaded);
  const sizeGB = episodes.reduce((sum, e) => sum + (e.sizeGB ?? 0), 0);
  const isSpecial = isSpecialSeason(item, season);
  const count = countEpisodes(episodes.length, isSpecial);
  return {
    title: `Delete ${nameSeason(item, season)}?`,
    message: `This deletes ${count} of ${item.title}.${describeRunning(item, season)}${describeSpace(sizeGB)} ${isSpecial ? 'The seasons stay' : item.joined ? 'Other episodes stay' : 'Other seasons stay'}.`,
    confirmLabel: `Delete ${nameSeason(item, season)}`,
    onConfirm,
  };
}

/** For several episodes at once, since the marks cannot be brought back. */
export function markNotWatchedRequest(count: number | undefined, onConfirm: () => void): ConfirmRequest {
  return {
    title: count ? `Mark ${count} Episodes as Not Watched?` : 'Mark as Not Watched?',
    message: 'This also clears where you stopped.',
    confirmLabel: 'Mark as Not Watched',
    onConfirm,
  };
}

function countEpisodes(count: number, isSpecial = false): string {
  const what = isSpecial ? 'special' : 'episode';
  return `${count} ${what}${count === 1 ? '' : 's'}`;
}

export function cancelDownloadRequest(download: Download, onConfirm: () => void): ConfirmRequest {
  const { season, installedCount = 0 } = download;
  const isSpecial = season === 0 && !download.joined?.[0];
  const installed =
    season !== null && installedCount > 0
      ? `, including ${countEpisodes(installedCount, isSpecial)} already installed`
      : '';
  const isOver = download.step === 'failed';
  const what = isOver ? 'This deletes everything' : 'This stops it and deletes everything';
  return {
    title: `${isOver ? 'Remove' : 'Cancel'} ${nameDownload(download)}?`,
    message: `${what} from this download${installed}.`,
    confirmLabel: isOver ? 'Remove Download' : 'Cancel Download',
    cancelLabel: isOver ? 'Cancel' : 'Back',
    onConfirm,
  };
}

/** What goes for a new release. Null when nothing does. */
export function replaceReleaseRequest(
  item: MediaItem,
  season: SeasonChoice,
  /** Null for all of them. */
  episodes: number[] | null,
  running: Download[],
  onConfirm: () => void
): ConfirmRequest | null {
  const isChosen = (number: number) => !episodes || episodes.includes(number);
  const installed =
    item.episodes?.filter((e) => isInSeason(e, season) && isChosen(e.number) && e.downloaded) ?? [];
  const isSpecial =
    season === 0 &&
    (episodes?.length
      ? episodes.every((n) => isExtraSpecial(item, 0, n))
      : isSpecialSeason(item, 0));
  const goes = [
    season === null && item.libraryStatus === 'ready' && 'deletes the movie file you have now',
    season !== null &&
      installed.length > 0 &&
      `deletes the ${countEpisodes(installed.length, isSpecial)} you have now`,
    running.length > 0 && 'ends the current download',
  ].filter(Boolean);
  if (goes.length === 0) return null;
  const part =
    season === null
      ? ''
      : season === 'all'
        ? ' '
        : ` ${describePart(season, [], episodes && episodes.length < 3 ? episodes : [], item.joined).join(' ')}`;
  return {
    title: `Replace ${item.title}${part.trimEnd()}?`,
    message: `This ${goes.join(' and ')}, then downloads the new release.`,
    confirmLabel: 'Replace',
    onConfirm,
  };
}

export function deleteAccountRequest(name: string, onConfirm: () => void): ConfirmRequest {
  return {
    title: `Delete ${name}?`,
    message: 'This deletes the account and what it has watched, in Jellyfin too. It cannot be brought back.',
    confirmLabel: 'Delete Account',
    onConfirm,
  };
}

export function reconnectVpnRequest(onConfirm: () => void): ConfirmRequest {
  return {
    title: 'Reconnect the VPN?',
    message: 'Downloads stop for a moment. The VPN may come back in another country.',
    confirmLabel: 'Reconnect',
    onConfirm,
  };
}

export function makeAdminRequest(name: string, onConfirm: () => void): ConfirmRequest {
  return {
    title: `Make ${name} an Admin?`,
    message:
      'Admins can change every setting, delete files and manage all accounts, in Jellyfin too.',
    confirmLabel: 'Make Admin',
    onConfirm,
  };
}

export function deleteSubtitleRequest(name: string, onConfirm: () => void): ConfirmRequest {
  return {
    title: `Delete ${name} Subtitles?`,
    message: 'This deletes the subtitle file.',
    confirmLabel: 'Delete Subtitle',
    onConfirm,
  };
}
