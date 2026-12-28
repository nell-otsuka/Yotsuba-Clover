import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import type { MediaItem } from '../../types';
import { CLOSE_BUTTON_CLASS } from '../ui/buttonClasses';
import { MediaImage } from '../ui/MediaImage';
import { ModalShell } from './ModalShell';

interface MediaPickerModalProps {
  mounted: boolean;
  closing: boolean;
  /** The `titleId` of its header. */
  titleId: string;
  /** For pictures, which need more room than a list. */
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
}

/** The window of everything that is picked or managed for a title. Fills the screen on phones. */
export function MediaPickerModal({
  mounted,
  closing,
  titleId,
  wide = false,
  onClose,
  children,
}: MediaPickerModalProps) {
  return (
    <ModalShell
      mounted={mounted}
      closing={closing}
      onClose={onClose}
      variant="fullscreen"
      ariaIds={{ labelledBy: titleId }}
      panelClassName={`flex h-full w-full flex-col overflow-hidden border-white/15 bg-surface-elevated shadow-2xl sm:rounded-2xl sm:border ${
        wide ? 'max-w-4xl sm:h-[min(88dvh,800px)]' : 'max-w-3xl sm:h-[min(88dvh,780px)]'
      }`}
    >
      {children}
    </ModalShell>
  );
}

interface MediaPickerHeaderProps {
  item: Pick<MediaItem, 'title' | 'poster'>;
  titleId: string;
  subtitle: ReactNode;
  desktopControls?: ReactNode;
  mobileAction?: ReactNode;
  mobileControls?: ReactNode;
  /** Without the line and the room below, for content that starts right there. */
  flush?: boolean;
  onClose: () => void;
  children?: ReactNode;
}

/** The title, its poster and the controls at the top of a `MediaPickerModal`. */
export function MediaPickerHeader({
  item,
  titleId,
  subtitle,
  desktopControls,
  mobileAction,
  mobileControls,
  flush = false,
  onClose,
  children,
}: MediaPickerHeaderProps) {
  return (
    <header
      className={`px-4 pt-3.5 sm:px-5 ${flush ? '' : 'border-b border-white/[0.08] pb-3.5'}`}
    >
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
