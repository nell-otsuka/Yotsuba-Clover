import { Download, Trash2 } from 'lucide-react';
import { SMALL_BUTTON_CLASS } from '../../components/ui/buttonClasses';
import { useContextMenuTrigger } from '../../components/ui/contextMenuTrigger';
import { MediaImage } from '../../components/ui/MediaImage';
import { useMediaMenu } from '../../components/ui/MediaMenuContext';
import type { MediaItem } from '../../types';
import { formatReadableType, isMovieFormat } from '../../utils/format';
import { formatLastWatched, formatStorageBytes, totalItemBytes } from '../../utils/storage';

function formatInstalledCount(item: MediaItem): string {
  const count = item.installedEpisodes ?? 0;
  if (isMovieFormat(item.format) || count <= 0) return '';
  return `${count} ${count === 1 ? 'Episode' : 'Episodes'}`;
}

interface StorageItemRowProps {
  item: MediaItem;
  dotColor: string;
  isAdmin: boolean;
  canDownload: boolean;
  canDelete: boolean;
  onOpenItem: (item: MediaItem) => void;
  onOpenReleases: (item: MediaItem) => void;
  onDeleteTitle: (item: MediaItem) => void;
}

export function StorageItemRow({
  item,
  dotColor,
  isAdmin,
  canDownload,
  canDelete,
  onOpenItem,
  onOpenReleases,
  onDeleteTitle,
}: StorageItemRowProps) {
  const mediaMenu = useMediaMenu();
  const bytes = totalItemBytes(item);
  const lastWatched = formatLastWatched(item.lastPlayedAt);
  const installedCount = formatInstalledCount(item);
  const contextHandlers = useContextMenuTrigger(
    () =>
      mediaMenu?.getTitleActions(item, {
        subtitle: bytes > 0 ? formatStorageBytes(bytes) : undefined,
        onOpen: onOpenItem,
        onDownload: canDownload ? onOpenReleases : undefined,
      }) ?? null
  );

  return (
    <div
      {...contextHandlers}
      className="context-menu-target flex flex-col gap-2.5 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 transition-colors hover:border-white/[0.12] hover:bg-white/[0.035] sm:flex-row sm:items-center sm:justify-between sm:gap-3"
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <button
          type="button"
          onClick={() => onOpenItem(item)}
          aria-label={`Open ${item.title}`}
          className="shrink-0 overflow-hidden rounded-md border border-white/10 transition-colors hover:border-white/25"
        >
          <MediaImage src={item.poster} className="h-12 w-8" />
        </button>

        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => onOpenItem(item)}
            className="block max-w-full truncate text-left text-xs font-semibold text-zinc-100 transition-colors hover:text-white hover:underline"
          >
            {item.title}
          </button>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-zinc-400">
            <span className="flex shrink-0 items-center gap-1.5">
              <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />
              {formatReadableType(item.format)}
            </span>
            {installedCount && <span className="shrink-0">{installedCount}</span>}
            <span className="text-zinc-500 max-sm:w-full">{lastWatched}</span>
          </div>
        </div>
      </div>

      <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:shrink-0 sm:justify-end sm:gap-2.5">
        <span className="shrink-0 whitespace-nowrap text-xs text-zinc-200 tabular-nums sm:min-w-[60px] sm:text-right">
          {bytes > 0 ? formatStorageBytes(bytes) : 'Size Unknown'}
        </span>

        {isAdmin && (
          <div className="flex items-center gap-2 max-[380px]:[&_svg]:hidden">
            {canDownload && (
              <button
                type="button"
                onClick={() => onOpenReleases(item)}
                className={SMALL_BUTTON_CLASS}
              >
                <Download className="h-3.5 w-3.5 text-zinc-400" />
                Pick Release
              </button>
            )}
            {canDelete && (
              <button
                type="button"
                onClick={() => onDeleteTitle(item)}
                className={`${SMALL_BUTTON_CLASS} hover:border-red-400/35 hover:bg-red-500/15 hover:text-red-200`}
              >
                <Trash2 className="h-3.5 w-3.5 text-red-400" />
                Delete Files
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
