import { useEffect, useState } from 'react';
import { watchPartyApi } from '../api/watchPartyApi';
import { WatchParty } from '../types';

/** How often the open rooms are checked, in milliseconds. */
const REFRESH_MS = 5000;

/** The open watch party rooms that play something, kept up to date while `enabled`. */
export function useWatchParties(enabled: boolean): WatchParty[] {
  const [parties, setParties] = useState<WatchParty[]>([]);

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    const load = () => {
      if (document.hidden) return;
      watchPartyApi
        .list()
        .then((list) => {
          if (!stopped) setParties(list.filter((party) => party.playing));
        })
        .catch(() => undefined);
    };
    load();
    const id = window.setInterval(load, REFRESH_MS);
    document.addEventListener('visibilitychange', load);
    return () => {
      stopped = true;
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', load);
    };
  }, [enabled]);

  return enabled ? parties : [];
}
