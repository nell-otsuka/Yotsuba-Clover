import type { ReactNode } from 'react';
import { useRef } from 'react';
import { usePresence } from '../../hooks/usePresence';
import { PICKER_MODAL_PANEL_CLASS } from './MediaPickerModalFrame';
import { ModalShell } from './ModalShell';

/** Keeps the most recent modal request alive during the exit animation. */
export function useStickyModalRequest<T>(request: T | null) {
  const lastRequest = useRef(request);
  if (request) lastRequest.current = request;
  const { mounted, closing } = usePresence(Boolean(request), 140);
  return { shown: lastRequest.current, mounted, closing };
}

interface PickerRequestModalProps {
  mounted: boolean;
  closing: boolean;
  ariaLabelledBy: string;
  onClose: () => void;
  children: ReactNode;
}

/** Shared fullscreen-on-mobile shell for media picker and manager modals. */
export function PickerRequestModal({
  mounted,
  closing,
  ariaLabelledBy,
  onClose,
  children,
}: PickerRequestModalProps) {
  return (
    <ModalShell
      mounted={mounted}
      closing={closing}
      onClose={onClose}
      variant="fullscreen"
      ariaIds={{ labelledBy: ariaLabelledBy }}
      panelClassName={PICKER_MODAL_PANEL_CLASS}
    >
      {children}
    </ModalShell>
  );
}
