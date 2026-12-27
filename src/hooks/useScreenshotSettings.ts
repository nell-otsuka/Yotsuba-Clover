import { useCallback, useEffect, useState } from 'react';
import {
  chooseScreenshotFolder,
  getScreenshotSettings,
  ScreenshotSettings,
  setScreenshotSaving,
} from '../utils/tauriDesktop';
import type { NotifyFn } from './useToasts';

/** Screenshot folder settings kept by the desktop app. Null in the browser. */
export function useScreenshotSettings(notify: NotifyFn) {
  const [settings, setSettings] = useState<ScreenshotSettings | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getScreenshotSettings().then((next) => {
      if (!cancelled) setSettings(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const run = useCallback(
    async (change: () => Promise<ScreenshotSettings>) => {
      try {
        setSettings(await change());
      } catch (err) {
        notify(
          'Could Not Change Screenshot Settings',
          err instanceof Error ? err.message : String(err),
          'warning'
        );
      }
    },
    [notify]
  );

  return {
    settings,
    setSaving: (enabled: boolean) => void run(() => setScreenshotSaving(enabled)),
    chooseFolder: () => void run(chooseScreenshotFolder),
  };
}
