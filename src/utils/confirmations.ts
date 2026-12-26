import { ConfirmRequest } from '../components/modals/ConfirmDialog';
import { MediaItem } from '../types';
import { formatSeason, isMovieFormat } from './format';

function describeSpace(sizeGB: number): string {
  return sizeGB >= 0.1 ? ` This frees ${sizeGB.toFixed(1)} GB.` : '';
}

export function deleteTitleRequest(item: MediaItem, onConfirm: () => void): ConfirmRequest {
  const what = isMovieFormat(item.format)
    ? `the movie file of ${item.title}`
    : `every downloaded episode of ${item.title}`;
  return {
    title: `Delete ${item.title}?`,
    message: `This deletes ${what}.${describeSpace(item.sizeGB ?? 0)} The title stays in your library.`,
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
  const what = season === 0 ? 'special' : 'episode';
  const count = `${episodes.length} ${what}${episodes.length === 1 ? '' : 's'}`;
  return {
    title: `Delete ${formatSeason(season)}?`,
    message: `This deletes ${count} of ${item.title}.${describeSpace(sizeGB)} ${season === 0 ? 'The seasons stay' : 'Other seasons stay'}.`,
    confirmLabel: `Delete ${formatSeason(season)}`,
    onConfirm,
  };
}

export function replaceDownloadRequest(onConfirm: () => void): ConfirmRequest {
  return {
    title: 'Already Downloading',
    message: 'This stops the current download and starts again with the new choice.',
    confirmLabel: 'Replace',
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

export function deleteSubtitleRequest(name: string, onConfirm: () => void): ConfirmRequest {
  return {
    title: 'Delete Subtitle?',
    message: `This deletes the file of ${name}.`,
    confirmLabel: 'Delete Subtitle',
    onConfirm,
  };
}
