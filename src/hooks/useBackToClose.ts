import { useEffect, useRef } from 'react';
import { openWindow } from '../utils/windowHistory';

/** Back closes this window first, and only then leaves the page. */
export function useBackToClose(open: boolean, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    return openWindow(() => onCloseRef.current());
  }, [open]);
}
