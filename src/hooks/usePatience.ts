import { useEffect, useState } from 'react';

const PATIENCE_MS = 2000;

/** True for the first moments, after which nothing should wait for a slow answer any longer. */
export function usePatience(subject = ''): boolean {
  const [doneFor, setDoneFor] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setDoneFor(subject), PATIENCE_MS);
    return () => clearTimeout(timer);
  }, [subject]);
  return doneFor !== subject;
}
