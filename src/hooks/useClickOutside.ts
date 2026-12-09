import { RefObject, useEffect } from 'react';

export function useClickOutside(
  refs: RefObject<HTMLElement | null>[],
  enabled: boolean,
  onClose: () => void
) {
  useEffect(() => {
    if (!enabled) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      const inside = refs.some((ref) => ref.current?.contains(target));
      if (!inside) onClose();
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [refs, enabled, onClose]);
}
