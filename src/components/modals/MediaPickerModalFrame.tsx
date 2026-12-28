import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import type { MediaItem } from '../../types';
import { CLOSE_BUTTON_CLASS } from '../ui/buttonClasses';
import { MediaImage } from '../ui/MediaImage';

export const PICKER_MODAL_PANEL_CLASS =
  'flex h-full w-full max-w-3xl flex-col overflow-hidden border-white/15 bg-surface-elevated shadow-2xl sm:h-[min(88dvh,780px)] sm:rounded-2xl sm:border';

interface MediaPickerHeaderProps {
  item: Pick<MediaItem, 'title' | 'poster'>;
  titleId: string;
  subtitle: ReactNode;
  desktopControls?: ReactNode;
  mobileAction?: ReactNode;
  mobileControls?: ReactNode;
  onClose: () => void;
  children?: ReactNode;
}

/** Shared header layout for full-height media picker and manager modals. */
export function MediaPickerHeader({
  item,
  titleId,
  subtitle,
  desktopControls,
  mobileAction,
  mobileControls,
  onClose,
  children,
}: MediaPickerHeaderProps) {
  return (
    <header className="border-b border-white/[0.08] px-4 py-3.5 sm:px-5">
      <div className="flex items-center gap-3">
        <MediaImage
          src={item.poster}
          className="h-12 w-8 shrink-0 rounded-md border border-white/10"
        />
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="truncate font-display text-base font-bold text-white">
            {item.title}
          </h2>
          {subtitle}
        </div>
        {desktopControls}
        {mobileAction}
        <button type="button" onClick={onClose} aria-label="Close" className={CLOSE_BUTTON_CLASS}>
          <X className="h-4 w-4" />
        </button>
      </div>
      {mobileControls}
      {children}
    </header>
  );
}
