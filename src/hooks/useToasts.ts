import { useCallback, useEffect, useRef, useState } from 'react';
import type { ToastNotice } from '../types';

export type NotifyFn = (
  title: string,
  detail?: string,
  tone?: ToastNotice['tone']
) => void;

const TOAST_VISIBLE_MS = 3800;
/** Says what is wrong and what to do, which takes longer to read. */
const WARNING_VISIBLE_MS = 8000;
const TOAST_EXIT_MS = 220;
const MAX_TOASTS = 4;

export function clearTimerMap(map: Map<number, number>) {
  for (const timer of map.values()) {
    window.clearTimeout(timer);
  }
  map.clear();
}

export function useToasts() {
  const [toasts, setToasts] = useState<ToastNotice[]>([]);
  const nextId = useRef(1);
  const timers = useRef<Map<number, number>>(new Map());
  const exitTimers = useRef<Map<number, number>>(new Map());

  useEffect(() => {
    const visible = timers.current;
    const exiting = exitTimers.current;
    return () => {
      clearTimerMap(visible);
      clearTimerMap(exiting);
    };
  }, []);

  const dismiss = useCallback((id: number) => {
    const existing = timers.current.get(id);
    if (existing !== undefined) {
      window.clearTimeout(existing);
      timers.current.delete(id);
    }
    if (exitTimers.current.has(id)) return;
    setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, exiting: true } : t)));
    const exitTimer = window.setTimeout(() => {
      exitTimers.current.delete(id);
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, TOAST_EXIT_MS);
    exitTimers.current.set(id, exitTimer);
  }, []);

  const notify: NotifyFn = useCallback(
    (title, detail, tone = 'neutral') => {
      const id = nextId.current++;
      setToasts((prev) => [...prev, { id, title, detail, tone, exiting: false }]);
      const timer = window.setTimeout(() => {
        timers.current.delete(id);
        dismiss(id);
      }, tone === 'warning' ? WARNING_VISIBLE_MS : TOAST_VISIBLE_MS);
      timers.current.set(id, timer);
    },
    [dismiss]
  );

  useEffect(() => {
    const open = toasts.filter((t) => !t.exiting);
    if (open.length > MAX_TOASTS) dismiss(open[0].id);
  }, [toasts, dismiss]);

  return { toasts, notify, dismiss };
}
