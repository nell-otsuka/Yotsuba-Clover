import { useCallback, useRef, useState } from 'react';
import { ToastNotice } from '../types';

export type NotifyFn = (
  title: string,
  detail?: string,
  tone?: ToastNotice['tone']
) => void;

const TOAST_VISIBLE_MS = 3800;
const TOAST_EXIT_MS = 220;

export function useToasts() {
  const [toasts, setToasts] = useState<ToastNotice[]>([]);
  const nextId = useRef(1);
  const timers = useRef<Map<number, number>>(new Map());

  const dismiss = useCallback((id: number) => {
    const existing = timers.current.get(id);
    if (existing !== undefined) {
      window.clearTimeout(existing);
      timers.current.delete(id);
    }
    setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, exiting: true } : t)));
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, TOAST_EXIT_MS);
  }, []);

  const notify: NotifyFn = useCallback(
    (title, detail, tone = 'neutral') => {
      const id = nextId.current++;
      setToasts((prev) => [...prev.slice(-3), { id, title, detail, tone, exiting: false }]);
      const timer = window.setTimeout(() => {
        timers.current.delete(id);
        dismiss(id);
      }, TOAST_VISIBLE_MS);
      timers.current.set(id, timer);
    },
    [dismiss]
  );

  return { toasts, notify, dismiss };
}
