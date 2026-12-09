import { useCallback, useRef, useState } from 'react';
import { ToastNotice } from '../types';

export type NotifyFn = (
  title: string,
  detail?: string,
  tone?: ToastNotice['tone']
) => void;

export function useToasts() {
  const [toasts, setToasts] = useState<ToastNotice[]>([]);
  const nextId = useRef(1);

  const notify: NotifyFn = useCallback(
    (title, detail, tone = 'neutral') => {
      const id = nextId.current++;
      setToasts((prev) => [...prev.slice(-3), { id, title, detail, tone }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    []
  );

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return { toasts, notify, dismiss };
}
