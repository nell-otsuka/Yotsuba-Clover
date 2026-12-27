import { Ban, Download as DownloadIcon, LucideIcon, RefreshCw, Subtitles, X } from 'lucide-react';
import { Download } from '../../types';
import { MenuAction } from '../ui/ActionMenu';

export interface DownloadActions {
  onRetry: (download: Download) => void;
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
  const pick = act('Pick Release', DownloadIcon, actions.onPickRelease);
  const subtitles = act('Search Subtitles', Subtitles, actions.onSearchSubtitles);
  const cancel = act('Cancel Download', Ban, actions.onCancel, true);
  const dismiss = act('Remove from List', X, actions.onDismiss);

  if (download.isCancelling) return { main: null, menu: [] };
  if (download.isStuck) return { main: pick, menu: [cancel] };
  switch (download.step) {
    case 'failed':
      return download.startedBy === 'app'
        ? { main: retry, menu: [pick, cancel] }
        : { main: pick, menu: [cancel] };
    case 'ready':
      return { main: download.subtitles === 'missing' ? subtitles : null, menu: [pick, dismiss] };
    case 'importing':
      return { main: null, menu: [cancel] };
    default:
      return { main: null, menu: [pick, cancel] };
  }
}
