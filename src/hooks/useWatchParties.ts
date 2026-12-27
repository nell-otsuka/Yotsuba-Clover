import { useEffect, useState } from 'react';
import { watchPartyApi } from '../api/watchPartyApi';
import { WatchParty } from '../types';

/** How often the open rooms are checked, in milliseconds. */
const REFRESH_MS = 5000;

/** The open watch party rooms that play something, kept up to date while `enabled`. */
export function useWatchParties(enabled: boolean) {
  const [parties, setParties] = useState<WatchParty[]>([]);
  const [isLoaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setParties([]);
      return;
    }
    let stopped = false;
    let latestReqId = 0;
    const load = () => {
      if (document.hidden) return;
      const reqId = ++latestReqId;
      watchPartyApi
        .list()
        .then((list) => {
          if (!stopped && reqId === latestReqId) {
            setParties(list.filter((party) => party.playing));
          }
        })
        .catch(() => undefined)
        .finally(() => !stopped && setLoaded(true));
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

  return { parties: enabled ? parties : [], isLoaded };
}
