import { useCallback, useEffect, useState } from 'react';
import { GeneralSettings, settingsApi } from '../api/settingsApi';
import { UserAccount } from '../types';
import { NotifyFn } from './useToasts';

const DEFAULT_SETTINGS: GeneralSettings = {
  bannerRotationSec: 8,
  keepSeeding: false,
};

export function useGeneralSettings(currentUser: UserAccount | null, notify: NotifyFn) {
  const [settings, setSettings] = useState<GeneralSettings>(DEFAULT_SETTINGS);
  const [saving, setSaving] = useState(false);

  const userId = currentUser?.id;

  useEffect(() => {
    if (!userId) {
      setSettings(DEFAULT_SETTINGS);
      return;
    }
    let active = true;
    void settingsApi
      .getGeneral()
      .then((data) => {
        if (active) setSettings(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [userId]);

  const updateSettings = useCallback(
    async (patch: Partial<GeneralSettings>): Promise<boolean> => {
      setSaving(true);
      try {
        const next = await settingsApi.updateGeneral(patch);
        setSettings(next);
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

  return { settings, saving, updateSettings };
}
