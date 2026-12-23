import { RefObject, useEffect, useRef } from 'react';

export function useClickOutside(
  refs: RefObject<HTMLElement | null>[],
  enabled: boolean,
  onClose: () => void
) {
  const refsRef = useRef(refs);
  refsRef.current = refs;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!enabled) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      const inside = refsRef.current.some((ref) => ref.current?.contains(target));
      if (!inside) onCloseRef.current();
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [enabled]);
}
