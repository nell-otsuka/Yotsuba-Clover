import { useEffect, useRef } from 'react';

/** Tells work that takes a while whether anyone can still see where its result would be shown. */
export function useIsOpen() {
  const isOpenRef = useRef(true);
  useEffect(() => {
    isOpenRef.current = true;
    return () => {
      isOpenRef.current = false;
    };
  }, []);
  return isOpenRef;
}
