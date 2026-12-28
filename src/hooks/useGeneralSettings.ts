import type { MutableRefObject } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { GeneralSettings, HostChoices } from '../api/settingsApi';
import { settingsApi } from '../api/settingsApi';
import type { UserAccount } from '../types';
import type { NotifyFn } from './useToasts';

const DEFAULT_SETTINGS: GeneralSettings = {
  bannerRotationSec: 8,
  keepSeeding: false,
  subtitleLanguage: 'en',
  quality: 1080,
  checkSubtitles: true,
  libraries: {},
  collections: null,
  anilistSignIn: false,
  appAddress: '',
  setupDone: true,
};

const RETRY_MS = 5000;
const SCAN_CHECK_MS = 3000;

/** Settings the rest of the app has to be read again for. */
const HOST_KEYS: (keyof GeneralSettings)[] = [
  'libraries',
  'collections',
  'subtitleLanguage',
  'setupDone',
];

function useHostChoicesPolling(
  userId: string | undefined,
  isAdmin: boolean,
  onHostChangedRef: MutableRefObject<() => void>
) {
  const [choices, setChoices] = useState<HostChoices | null>(null);

  const loadChoices = useCallback(
    () =>
      settingsApi
        .getChoices()
        .then(setChoices)
        .catch(() => {}),
    []
  );
  const isIncomplete = !choices || Boolean(choices.isJellyfinAway);
  useEffect(() => {
    if (!userId || !isAdmin || !isIncomplete) return;
    void loadChoices();
    const timer = setInterval(() => void loadChoices(), RETRY_MS);
    return () => clearInterval(timer);
  }, [userId, isAdmin, isIncomplete, loadChoices]);

  const isScanning = choices?.isScanning ?? false;
  useEffect(() => {
    if (!isScanning) return;
    const timer = setInterval(() => void loadChoices(), SCAN_CHECK_MS);
    return () => {
      clearInterval(timer);
      // What it found can be shown now
      onHostChangedRef.current();
    };
  }, [isScanning, loadChoices]);

  return { choices, loadChoices };
}

function useGeneralSettingsLoader(userId: string | undefined) {
  const [settings, setSettings] = useState<GeneralSettings>(DEFAULT_SETTINGS);
  /** Nothing can be changed before, or the usual values would be saved over the real ones. */
  const [isLoaded, setIsLoaded] = useState(false);
  const requestRef = useRef(0);
  const retryRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  /** Reads them again, since another admin or another device can have changed them. */
  const reload = useCallback(async () => {
    const request = ++requestRef.current;
    clearTimeout(retryRef.current);
    try {
      const data = await settingsApi.getGeneral();
      if (request !== requestRef.current) return;
      setSettings(data);
      setIsLoaded(true);
    } catch {
      if (request !== requestRef.current) return;
      retryRef.current = setTimeout(() => void reload(), RETRY_MS);
    }
  }, []);

  useEffect(() => {
    if (!userId) {
      setSettings(DEFAULT_SETTINGS);
      setIsLoaded(false);
      return;
    }
    void reload();
    return () => {
      requestRef.current += 1;
      clearTimeout(retryRef.current);
    };
  }, [userId, reload]);

  return { settings, setSettings, isLoaded, requestRef, reload };
}

export function useGeneralSettings(
  currentUser: UserAccount | null,
  notify: NotifyFn,
  onHostChanged: () => void
) {
  const [saving, setSaving] = useState(false);
  const onHostChangedRef = useRef(onHostChanged);
  onHostChangedRef.current = onHostChanged;

  const userId = currentUser?.id;
  const isAdmin = currentUser?.role === 'admin';
  const { settings, setSettings, isLoaded, requestRef, reload } = useGeneralSettingsLoader(userId);
  const { choices, loadChoices } = useHostChoicesPolling(userId, isAdmin, onHostChangedRef);

  const updateSettings = useCallback(
    async (patch: Partial<GeneralSettings>): Promise<boolean> => {
      setSaving(true);
      requestRef.current += 1;
      try {
        const next = await settingsApi.updateGeneral(patch);
        setSettings(next);
        if (HOST_KEYS.some((key) => key in patch)) onHostChangedRef.current();
        return true;
      } catch (err) {
        notify(
          'Could Not Save Setting',
          err instanceof Error ? err.message : 'Yotsuba does not answer',
          'warning'
        );
        return false;
      } finally {
        setSaving(false);
      }
    },
    [notify, requestRef, setSettings]
  );

  /** After a library was made, changed or removed. A renamed one has a new id everywhere. */
  const reloadLibraries = useCallback(async () => {
    await Promise.all([reload(), loadChoices()]);
    onHostChangedRef.current();
  }, [reload, loadChoices]);

  return {
    settings,
    choices,
    saving: saving || !isLoaded,
    updateSettings,
    loadChoices,
    reload,
    reloadLibraries,
  };
}
