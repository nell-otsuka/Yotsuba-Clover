import { useCallback, useEffect, useState } from 'react';
import { GeneralSettings, settingsApi } from '../api/settingsApi';
import { UserAccount } from '../types';
import { NotifyFn } from './useToasts';

const DEFAULT_SETTINGS: GeneralSettings = {
  bannerRotationSec: 8,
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

  const updateBannerRotation = useCallback(
    async (bannerRotationSec: number): Promise<boolean> => {
      setSaving(true);
      try {
        const next = await settingsApi.updateGeneral({ bannerRotationSec });
        setSettings(next);
        return true;
      } catch (err) {
        notify(
          'Could not save setting',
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

  return { settings, saving, updateBannerRotation };
}
