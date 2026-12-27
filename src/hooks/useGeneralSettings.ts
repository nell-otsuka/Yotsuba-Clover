import { useCallback, useEffect, useRef, useState } from 'react';
import { GeneralSettings, HostChoices, settingsApi } from '../api/settingsApi';
import { UserAccount } from '../types';
import { NotifyFn } from './useToasts';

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

/** Settings the rest of the app has to be read again for. */
const HOST_KEYS: (keyof GeneralSettings)[] = [
  'libraries',
  'collections',
  'subtitleLanguage',
  'setupDone',
];

export function useGeneralSettings(
  currentUser: UserAccount | null,
  notify: NotifyFn,
  onHostChanged: () => void
) {
  const [settings, setSettings] = useState<GeneralSettings>(DEFAULT_SETTINGS);
  /** Nothing can be changed before, or the usual values would be saved over the real ones. */
  const [isLoaded, setIsLoaded] = useState(false);
  const [choices, setChoices] = useState<HostChoices | null>(null);
  const [saving, setSaving] = useState(false);
  const onHostChangedRef = useRef(onHostChanged);
  onHostChangedRef.current = onHostChanged;

  const userId = currentUser?.id;
  const isAdmin = currentUser?.role === 'admin';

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

  const loadChoices = useCallback(
    () =>
      settingsApi
        .getChoices()
        .then(setChoices)
        .catch(() => {}),
    []
  );
  useEffect(() => {
    if (!userId || !isAdmin || choices) return;
    void loadChoices();
    const timer = setInterval(() => void loadChoices(), RETRY_MS);
    return () => clearInterval(timer);
  }, [userId, isAdmin, choices, loadChoices]);

  const updateSettings = useCallback(
    async (patch: Partial<GeneralSettings>): Promise<boolean> => {
      setSaving(true);
      requestRef.current += 1;
      try {
        const next = await settingsApi.updateGeneral(patch);
        setSettings(next);
        const { libraries } = patch;
        if (libraries) {
          setChoices(
            (shown) =>
              shown && {
                ...shown,
                libraries: shown.libraries.map((l) => ({ ...l, use: libraries[l.id] ?? l.use })),
              }
          );
        }
        if (HOST_KEYS.some((key) => key in patch)) onHostChangedRef.current();
        return true;
      } catch (err) {
        notify(
          'Could Not Save Setting',
          err instanceof Error ? err.message : 'Server error',
          'warning'
        );
        return false;
      } finally {
        setSaving(false);
      }
    },
    [notify]
  );

  return { settings, choices, saving: saving || !isLoaded, updateSettings, loadChoices, reload };
}
