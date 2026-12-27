import { ConfirmRequest } from '../components/modals/ConfirmDialog';
import { Download, MediaItem, SeasonChoice } from '../types';
import { formatEpisodes, formatGB, isInSeason, listSeasonDownloads, nameDownload } from './downloads';
import { formatSeason, isMovieFormat } from './format';

function describeSpace(sizeGB: number): string {
  return sizeGB >= 0.1 ? ` This frees ${formatGB(sizeGB)}.` : '';
}

/** What is on its way goes too. */
function describeRunning({ downloads }: MediaItem, season: SeasonChoice): string {
  return listSeasonDownloads(downloads, season).length > 0
    ? ' What is downloading stops and goes too.'
    : '';
}

export function deleteTitleRequest(item: MediaItem, onConfirm: () => void): ConfirmRequest {
  const what = isMovieFormat(item.format)
    ? `the movie file of ${item.title}`
    : `every downloaded episode of ${item.title}`;
  return {
    title: `Delete ${item.title}?`,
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
  const count = countEpisodes(episodes.length, season === 0);
  return {
    title: `Delete ${formatSeason(season)}?`,
    message: `This deletes ${count} of ${item.title}.${describeRunning(item, season)}${describeSpace(sizeGB)} ${season === 0 ? 'The seasons stay' : 'Other seasons stay'}.`,
    confirmLabel: `Delete ${formatSeason(season)}`,
    onConfirm,
  };
}

/** For several episodes at once, since the marks cannot be brought back. */
export function markNotWatchedRequest(count: number, onConfirm: () => void): ConfirmRequest {
  return {
    title: `Mark ${count} Episodes as Not Watched?`,
    message: 'Where you stopped in them is cleared too.',
    confirmLabel: 'Mark',
    onConfirm,
  };
}

function countEpisodes(count: number, isSpecial = false): string {
  const what = isSpecial ? 'special' : 'episode';
  return `${count} ${what}${count === 1 ? '' : 's'}`;
}

export function cancelDownloadRequest(download: Download, onConfirm: () => void): ConfirmRequest {
  const { season, installedCount = 0 } = download;
  const installed =
    season !== null && installedCount > 0
      ? `, including ${countEpisodes(installedCount, season === 0)} already installed`
      : '';
  const what =
    download.step === 'failed' ? 'This deletes everything' : 'This stops it and deletes everything';
  return {
    title: `Cancel ${nameDownload(download)}?`,
    message: `${what} from this download${installed}.`,
    confirmLabel: 'Cancel Download',
    cancelLabel: 'Back',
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
  const goes = [
    season === null && item.libraryStatus === 'ready' && 'deletes the movie file you have now',
    season !== null &&
      installed.length > 0 &&
      `deletes the ${countEpisodes(installed.length, season === 0)} you have now`,
    running.length > 0 && 'ends the current download',
  ].filter(Boolean);
  if (goes.length === 0) return null;
  const part =
    season === null
      ? ''
      : season === 'all'
        ? ' '
        : ` ${episodes && episodes.length < 3 ? `${season > 0 ? `${formatSeason(season)} ` : ''}${formatEpisodes(episodes, season)}` : formatSeason(season)}`;
  return {
    title: `Replace ${item.title}${part.trimEnd()}?`,
    message: `This ${goes.join(' and ')}, then downloads the new release.`,
    confirmLabel: 'Replace',
    cancelLabel: 'Back',
    onConfirm,
  };
}

export function deleteAccountRequest(name: string, onConfirm: () => void): ConfirmRequest {
  return {
    title: `Delete ${name}?`,
    message: 'This deletes the account and what it has watched. It cannot be brought back.',
    confirmLabel: 'Delete Account',
    onConfirm,
  };
}

export function reconnectVpnRequest(onConfirm: () => void): ConfirmRequest {
  return {
    title: 'Reconnect the VPN?',
    message: 'Downloads stop for a moment. The VPN may come back in another country.',
    confirmLabel: 'Reconnect',
    cancelLabel: 'Back',
    onConfirm,
  };
}

export function makeAdminRequest(name: string, onConfirm: () => void): ConfirmRequest {
  return {
    title: `Make ${name} an Admin?`,
    message:
      'Admins can change every setting, delete files and manage all accounts, in Jellyfin too.',
    confirmLabel: 'Make Admin',
    cancelLabel: 'Back',
    onConfirm,
  };
}

export function deleteSubtitleRequest(name: string, onConfirm: () => void): ConfirmRequest {
  return {
    title: 'Delete Subtitle?',
    message: `This deletes the file of ${name}.`,
    confirmLabel: 'Delete Subtitle',
    onConfirm,
  };
}
