import { useCallback, useEffect, useState } from 'react';
import { DownloadSettings, systemApi } from '../api/arrApi';
import { NotifyFn } from './useToasts';

export function useDownloadSettings(notify: NotifyFn) {
  const [settings, setSettings] = useState<DownloadSettings | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  const reload = useCallback(() => {
    setFailed(false);
    systemApi
      .getDownloadSettings()
      .then(setSettings)
      .catch(() => setFailed(true));
  }, []);

  useEffect(reload, [reload]);

  const save = async (minSeeders: number): Promise<boolean> => {
    setSaving(true);
    try {
      setSettings(await systemApi.updateDownloadSettings({ minSeeders }));
      notify('Minimum Seeders Saved', `Automatic downloads need at least ${minSeeders}`, 'success');
      return true;
    } catch (err) {
      notify(
        'Could Not Save',
        err instanceof Error ? err.message : 'Check Prowlarr status',
        'warning'
      );
      return false;
    } finally {
      setSaving(false);
    }
  };

  return { settings, failed, saving, reload, save };
}
