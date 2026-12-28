import { useRef } from 'react';

function hasSameValues(a: object, b: object): boolean {
  const before = new Map<string, unknown>(Object.entries(a));
  const after = Object.entries(b);
  return (
    before.size === after.length &&
    after.every(([key, value]) => before.has(key) && Object.is(before.get(key), value))
  );
}

/** The object or list from the last render while nothing in it changed, so what reads it can skip a render. */
export function useStableObject<T extends object>(value: T): T {
  const keptRef = useRef(value);
  if (!hasSameValues(keptRef.current, value)) keptRef.current = value;
  return keptRef.current;
}
