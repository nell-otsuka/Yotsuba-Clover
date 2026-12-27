import { FormEvent, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { settingsApi } from '../../api/settingsApi';

/** The folder whose disk has to have room for a download. */
export function MediaFolderSetting() {
  /** Null while it loads. */
  const [saved, setSaved] = useState<string | null>(null);
  const [folder, setFolder] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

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
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await settingsApi.saveMediaFolder(typed);
      setSaved(typed);
      setFolder(typed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    }
    setSaving(false);
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-2.5">
      <div>
        <h2 className="font-display text-base font-bold text-white">Free Space</h2>
        <p className="mt-0.5 text-xs text-zinc-400">
          Downloads that do not fit on the disk of this folder are refused. Leave blank to use the
          disk of Sonarr and Radarr.
        </p>
      </div>
      <div className="flex gap-2">
        <input
          type="text"
          aria-label="Free Space"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="/mnt/media"
          value={folder}
          disabled={saved === null}
          onChange={(e) => {
            setError('');
            setFolder(e.target.value);
          }}
          className="h-10 min-w-0 flex-1 rounded-xl border border-white/10 bg-black/45 px-3 text-xs text-white placeholder:text-zinc-600 outline-none focus:border-white/25"
        />
        <button
          type="submit"
          disabled={saving || saved === null || typed === saved}
          className="bg-accent text-accent-fg inline-flex h-10 w-20 shrink-0 items-center justify-center rounded-xl text-xs font-semibold transition-opacity disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-label="Saving" /> : 'Save'}
        </button>
      </div>
      {error && (
        <p className="text-xs text-red-300" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
