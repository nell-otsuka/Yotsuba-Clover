import { ConfirmRequest } from '../components/modals/ConfirmDialog';
import { MediaItem } from '../types';
import { isMovieFormat } from './format';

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
  const episodes = (item.episodes ?? []).filter((e) => (e.season || 1) === season && e.downloaded);
  const sizeGB = episodes.reduce((sum, e) => sum + (e.sizeGB ?? 0), 0);
  const count = episodes.length === 1 ? '1 episode' : `${episodes.length} episodes`;
  return {
    title: `Delete Season ${season}?`,
    message: `This deletes ${count} of ${item.title}.${describeSpace(sizeGB)} Other seasons stay.`,
    confirmLabel: `Delete Season ${season}`,
    onConfirm,
  };
}

export function replaceDownloadRequest(onConfirm: () => void): ConfirmRequest {
  return {
    title: 'Already downloading',
    message: 'This stops the current download and starts again with the new choice.',
    confirmLabel: 'Replace',
    onConfirm,
  };
}
