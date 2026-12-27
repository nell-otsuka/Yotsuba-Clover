import { useCallback, useEffect, useRef, useState } from 'react';
import { authApi } from '../api/authApi';
import { settingsApi } from '../api/settingsApi';
import type { FoundService, ServiceEntry, ServiceId, ServiceState } from '../api/settingsApi';

/** Loads initial server setup state before sign-in. */
export function getAuthSetup() {
  return authApi.getSetup();
}

/** Saves the Jellyfin server address during first-time setup. */
export function saveJellyfinAddress(address: string) {
  return authApi.setJellyfin(address);
}

const errorText = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong');

/** The services of this host, and those that run nearby without being used yet. */
export function useServices(onChanged: () => void) {
  const [services, setServices] = useState<ServiceState[] | null>(null);
  /** Null while it is looking. */
  const [found, setFound] = useState<FoundService[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;

  useEffect(() => {
    let active = true;
    settingsApi
      .getServices()
      .then((next) => active && setServices(next))
      .catch((err: unknown) => active && setLoadError(errorText(err)));
    void settingsApi
      .findServices()
      .catch(() => [])
      .then((next) => active && setFound(next));
    return () => {
      active = false;
    };
  }, []);

  const apply = useCallback((next: ServiceState[]) => {
    setServices(next);
    onChangedRef.current();
  }, []);

  /** Returns what is wrong, or an empty text when it was saved. */
  const save = useCallback(
    async (id: ServiceId, entry: ServiceEntry): Promise<string> => {
      try {
        apply(await settingsApi.saveService(id, entry));
        setFound((shown) => shown && shown.filter((service) => service.id !== id));
        return '';
      } catch (err) {
        return errorText(err);
      }
    },
    [apply]
  );

  const remove = useCallback(
    async (id: ServiceId): Promise<string> => {
      try {
        apply(await settingsApi.removeService(id));
        return '';
      } catch (err) {
        return errorText(err);
      }
    },
    [apply]
  );

  return { services, found, loadError, save, remove };
}

export type Services = ReturnType<typeof useServices>;
