import { useCallback, useEffect, useState } from 'react';
import { settingsApi, SubtitleAccount } from '../api/settingsApi';

const errorText = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong');

/** The OpenSubtitles.com account that Bazarr uses to find subtitles. */
export function useSubtitleAccount() {
  const [account, setAccount] = useState<SubtitleAccount | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    settingsApi
      .getSubtitleAccount()
      .then((next) => alive && setAccount(next))
      .catch((err: unknown) => alive && setError(errorText(err)));
    return () => {
      alive = false;
    };
  }, []);

  const run = useCallback(async (action: () => Promise<SubtitleAccount>) => {
    setBusy(true);
    setError('');
    try {
      setAccount(await action());
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  const save = useCallback(
    (username: string, password: string) =>
      run(() => settingsApi.saveSubtitleAccount(username, password)),
    [run],
  );
  const remove = useCallback(() => run(() => settingsApi.removeSubtitleAccount()), [run]);

  return { account, busy, error, save, remove };
}
