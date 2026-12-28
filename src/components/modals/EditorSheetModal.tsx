import { Fragment, useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useLatchedPresence } from '../../hooks/usePresence';
import { ConfirmDialog } from './ConfirmDialog';
import type { ConfirmRequest } from './ConfirmDialog';
import { ModalShell } from './ModalShell';

interface EditorSheetModalProps<T> {
  value: T | null;
  ariaLabel: (shown: T) => string;
  discardMessage: string;
  saving: boolean;
  onClose: () => void;
  panelClassName?: string;
  children: (args: { shown: T; onClose: () => void; onEdited: (edited: boolean) => void }) => ReactNode;
}

/**
 * Shared edge-anchored sheet modal for editor forms with latched exit content
 * and an automatic discard-changes confirmation prompt when dirty.
 */
export function EditorSheetModal<T>({
  value,
  ariaLabel,
  discardMessage,
  saving,
  onClose,
  panelClassName = 'flex max-h-[92dvh] w-full max-w-md flex-col sm:max-h-[85dvh]',
  children,
}: EditorSheetModalProps<T>) {
  const { shown, mounted, closing } = useLatchedPresence(value, 180);
  const isEditedRef = useRef(false);
  const [question, setQuestion] = useState<ConfirmRequest | null>(null);
  const onEdited = useCallback((edited: boolean) => {
    isEditedRef.current = edited;
  }, []);

  // What is opened next starts clean, also while the last one is still leaving
  const [opened, setOpened] = useState({ value, count: 0 });
  if (value !== opened.value) setOpened({ value, count: opened.count + (value ? 1 : 0) });
  useLayoutEffect(() => {
    isEditedRef.current = false;
    setQuestion(null);
  }, [value]);

  if (!shown || !mounted) return null;

  const askClose = () => {
    if (saving) return;
    if (!isEditedRef.current) {
      onClose();
      return;
    }
    setQuestion({
      title: 'Discard Changes?',
      message: discardMessage,
      confirmLabel: 'Discard',
      cancelLabel: 'Cancel',
      onConfirm: onClose,
    });
  };

  return (
    <>
      <ModalShell
        mounted={mounted}
        closing={closing}
        onClose={askClose}
        variant="sheet"
        ariaLabel={ariaLabel(shown)}
        panelClassName={panelClassName}
      >
        <Fragment key={opened.count}>{children({ shown, onClose: askClose, onEdited })}</Fragment>
      </ModalShell>
      <ConfirmDialog request={question} onClose={() => setQuestion(null)} />
    </>
  );
}
