import { useEffect, useState } from 'react';
import { settingsApi } from '../api/settingsApi';
import { errorText } from '../utils/apiError';

/** The folder whose disk has to have room for a download, and the text typed for it. */
export function useMediaFolder() {
  /** Null while it loads. */
  const [saved, setSaved] = useState<string | null>(null);
  const [folder, setFolder] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    settingsApi
      .getMediaFolder()
      .then((next) => {
        if (!active) return;
        setSaved(next);
        setFolder(next);
      })
      .catch((err: Error) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, []);

  const typed = folder.trim();
  const change = (next: string) => {
    setError('');
    setFolder(next);
  };
  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await settingsApi.saveMediaFolder(typed);
      setSaved(typed);
      setFolder(typed);
    } catch (err) {
      setError(errorText(err));
    }
    setSaving(false);
  };

  return { folder, isLoaded: saved !== null, isChanged: typed !== saved, saving, error, change, save };
}
