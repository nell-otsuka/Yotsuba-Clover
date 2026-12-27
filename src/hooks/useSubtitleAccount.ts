import { useCallback, useEffect, useState } from 'react';
import { settingsApi, SubtitleAccount } from '../api/settingsApi';

const errorText = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong');

/** The OpenSubtitles.com account that Bazarr uses to find subtitles. */
export function useSubtitleAccount(hasBazarr: boolean) {
  const [account, setAccount] = useState<SubtitleAccount | null>(null);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    if (!hasBazarr) return;
    let alive = true;
    setLoadError('');
    settingsApi
      .getSubtitleAccount()
      .then((next) => alive && setAccount(next))
      .catch((err: unknown) => alive && setLoadError(errorText(err)));
    return () => {
      alive = false;
    };
  }, [hasBazarr]);

  /** Returns what is wrong, or an empty text when it worked. */
  const run = useCallback(async (action: () => Promise<SubtitleAccount>) => {
    try {
      setAccount(await action());
      setLoadError('');
      return '';
    } catch (err) {
      return errorText(err);
    }
  }, []);

  const save = useCallback(
    (username: string, password: string) =>
      run(() => settingsApi.saveSubtitleAccount(username, password)),
    [run]
  );
  const remove = useCallback(() => run(() => settingsApi.removeSubtitleAccount()), [run]);

  return { account, loadError, save, remove };
}
