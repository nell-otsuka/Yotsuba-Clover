import { LucideIcon, RefreshCw, SlidersHorizontal, Subtitles, Trash2, X } from 'lucide-react';
import { Download } from '../../types';
import { MenuAction } from '../ui/ActionMenu';

export interface DownloadActions {
  onRetry: (download: Download) => void;
  onTryAnotherRelease: (download: Download) => void;
  onPickRelease: (download: Download) => void;
  onSearchSubtitles: (download: Download) => void;
  onCancel: (download: Download) => void;
  onDismiss: (download: Download) => void;
}

interface Choices {
  /** The next sensible thing to do, if there is one. */
  main: MenuAction | null;
  menu: MenuAction[];
}

export function listActions(download: Download, actions: DownloadActions): Choices {
  const act = (
    label: string,
    icon: LucideIcon,
    run: (download: Download) => void,
    isDangerous = false
  ): MenuAction => ({ label, icon, onSelect: () => run(download), isDangerous });

  const retry = act('Try Again', RefreshCw, actions.onRetry);
  const another = act('Try Another Release', RefreshCw, actions.onTryAnotherRelease);
  const pick = act('Pick Release', SlidersHorizontal, actions.onPickRelease);
  const subtitles = act('Search Subtitles', Subtitles, actions.onSearchSubtitles);
  const cancel = act('Cancel Download', Trash2, actions.onCancel, true);
  const dismiss = act('Remove from List', X, actions.onDismiss);

  if (download.isStuck) return { main: another, menu: [pick, cancel] };
  switch (download.step) {
    case 'nothing':
      return { main: pick, menu: [retry, dismiss] };
    case 'failed':
      return download.startedBy === 'app'
        ? { main: retry, menu: [another, pick, dismiss] }
        : { main: another, menu: [pick, cancel] };
    case 'ready':
      return { main: download.subtitles === 'missing' ? subtitles : null, menu: [pick, dismiss] };
    case 'importing':
      return { main: null, menu: [cancel] };
    default:
      return { main: null, menu: [another, pick, cancel] };
  }
}
