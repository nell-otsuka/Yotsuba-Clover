import { FormEvent, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useDownloadSettings } from '../../hooks/useDownloadSettings';
import { NotifyFn } from '../../hooks/useToasts';

interface DownloadSettingsSectionProps {
  isAdmin: boolean;
  onNotify: NotifyFn;
}

export function DownloadSettingsSection({ isAdmin, onNotify }: DownloadSettingsSectionProps) {
  const { settings, failed, saving, reload, save } = useDownloadSettings(onNotify);
  const [draft, setDraft] = useState<string | null>(null);

  const saved = settings?.minSeeders?.toString() ?? '';
  const value = draft ?? saved;
  const canSave = !saving && value !== '' && value !== saved;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (canSave && (await save(Number(value)))) setDraft(null);
  };

  return (
    <section className="glass-panel flex flex-col gap-5 rounded-2xl p-5">
      <h2 className="font-display text-base font-bold text-white">Automatic Downloads</h2>

      {failed ? (
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-zinc-400">Could not reach Prowlarr</p>
          <button
            onClick={reload}
            className="glass-pill h-9 rounded-xl px-4 text-xs font-medium text-zinc-200 hover:text-white"
          >
            Try Again
          </button>
        </div>
      ) : !settings ? (
        <Loader2 className="h-5 w-5 animate-spin text-zinc-500" aria-label="Loading" />
      ) : (
        <form onSubmit={(e) => void submit(e)} className="flex items-end justify-between gap-4">
          <label className="flex flex-col gap-2">
            <span className="text-xs font-medium text-zinc-300">Minimum Seeders</span>
            <input
              type="number"
              min={1}
              max={50}
              step={1}
              required
              disabled={!isAdmin || saving}
              autoComplete="off"
              data-lpignore="true"
              data-1p-ignore="true"
              value={value}
              placeholder="Mixed"
              onChange={(e) => setDraft(e.target.value)}
              className="h-9 w-32 rounded-xl border border-white/10 bg-black/45 px-3 text-xs text-white outline-none focus:border-white/25 disabled:opacity-60"
            />
          </label>
          {isAdmin && (
            <button
              type="submit"
              disabled={!canSave}
              className="bg-accent text-accent-fg h-9 rounded-xl px-4 text-xs font-semibold transition-opacity disabled:opacity-40"
            >
              Save
            </button>
          )}
        </form>
      )}
    </section>
  );
}
