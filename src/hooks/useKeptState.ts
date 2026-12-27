import { Dispatch, SetStateAction, useEffect, useState } from 'react';

const kept = new Map<string, unknown>();

/** State that is still there when the same place is opened again, until the app is closed. */
export function useKeptState<T>(name: string, initial: T): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => (kept.has(name) ? (kept.get(name) as T) : initial));
  useEffect(() => {
    kept.set(name, value);
  }, [name, value]);
  return [value, setValue];
}
