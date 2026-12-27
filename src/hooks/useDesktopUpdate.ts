import { useCallback, useEffect, useState } from 'react';
import { AppVersion, checkForUpdate, getAppVersion, installUpdate } from '../utils/tauriDesktop';
import type { NotifyFn } from './useToasts';

const LATER_KEY = 'yotsuba-update-later';
const CHECK_AGAIN_MS = 6 * 60 * 60 * 1000;

/** New versions of the desktop app. Everything stays null in the browser. */
export function useDesktopUpdate(notify: NotifyFn) {
  const [app, setApp] = useState<AppVersion | null>(null);
  const [version, setVersion] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [checking, setChecking] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    // Without a connection there is nothing to say, the next check finds it
    const look = async () => {
      const found = await checkForUpdate().catch(() => null);
      if (!active || !found) return;
      setVersion(found);
      // The session ends with the app, so Later means the next time it opens
      if (sessionStorage.getItem(LATER_KEY) !== found) setAsking(true);
    };
    void getAppVersion().then((current) => {
      if (!active) return;
      setApp(current);
      if (!current?.canUpdate) return;
      void look();
      timer = window.setInterval(() => void look(), CHECK_AGAIN_MS);
    });
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const check = useCallback(async () => {
    setChecking(true);
    try {
      const found = await checkForUpdate();
      setVersion(found);
      if (found) setAsking(true);
      else notify('Up to Date', undefined, 'success');
    } catch (err) {
      console.warn('[update] check failed:', err);
      notify('Could Not Check for Updates', 'The update server does not answer', 'warning');
    } finally {
      setChecking(false);
    }
  }, [notify]);

  const later = useCallback(() => {
    if (version) sessionStorage.setItem(LATER_KEY, version);
    setAsking(false);
  }, [version]);

  const install = useCallback(async () => {
    setProgress(0);
    try {
      await installUpdate(setProgress);
    } catch (err) {
      setProgress(null);
      console.warn('[update] install failed:', err);
      notify('Could Not Update', 'Try again, or download it on GitHub', 'warning');
    }
  }, [notify]);

  return { app, version, asking, checking, progress, check, later, install };
}

export type DesktopUpdate = ReturnType<typeof useDesktopUpdate>;
