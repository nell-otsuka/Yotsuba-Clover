import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { ConfirmDialog, ConfirmRequest } from '../../components/modals/ConfirmDialog';
import { SubtitleAccount } from '../../api/settingsApi';
import { useSubtitleAccount } from '../../hooks/useSubtitleAccount';

const STATUS: Record<SubtitleAccount['status'], { label: string; className: string }> = {
  on: { label: 'On', className: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300' },
  wrong: {
    label: 'Wrong username or password',
    className: 'border-red-400/30 bg-red-500/10 text-red-300',
  },
  off: { label: 'Off', className: 'border-white/10 bg-white/[0.04] text-zinc-400' },
};

const INPUT =
  'h-10 rounded-xl border border-white/10 bg-black/45 px-3 text-sm text-white placeholder:text-zinc-600 outline-none focus:border-white/25';

export function SubtitleAccountCard() {
  const { account, busy, error, save, remove } = useSubtitleAccount();
  const [editing, setEditing] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [question, setQuestion] = useState<ConfirmRequest | null>(null);

  const status = account ? STATUS[account.status] : null;
  const showForm = account && (!account.username || account.status === 'wrong' || editing);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await save(username.trim(), password)) {
      setEditing(false);
      setPassword('');
    }
  };

  return (
    <section className="glass-panel flex flex-col gap-4 rounded-2xl p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-bold text-white">OpenSubtitles Account</h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Finds subtitles for more titles. Free on OpenSubtitles.com.
          </p>
        </div>
        {status && (
          <span
            className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${status.className}`}
          >
            {status.label}
          </span>
        )}
      </div>

      {!account && !error && <Loader2 className="h-4 w-4 animate-spin text-zinc-500" />}

      {account?.username && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-zinc-300">
            Signed in as <span className="font-semibold text-white">{account.username}</span>
          </span>
          <div className="flex gap-2">
            {!showForm && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setUsername(account.username ?? '');
                  setEditing(true);
                }}
                className="h-8 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white disabled:opacity-50"
              >
                Change
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                setQuestion({
                  title: 'Remove OpenSubtitles Account?',
                  message: 'Bazarr stops looking for subtitles there. Subtitles you have stay.',
                  confirmLabel: 'Remove',
                  onConfirm: () => void remove(),
                })
              }
              className="h-8 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-zinc-300 transition-colors hover:border-red-400/35 hover:bg-red-500/15 hover:text-red-200 disabled:opacity-50"
            >
              Remove
            </button>
          </div>
        </div>
      )}

      {showForm && (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          autoComplete="off"
          className="flex flex-col gap-3"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-zinc-400">Username</span>
              <input
                type="text"
                name="yotsuba-opensubtitles-user"
                autoComplete="off"
                data-lpignore="true"
                data-1p-ignore="true"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className={INPUT}
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-zinc-400">Password</span>
              <input
                type="password"
                name="yotsuba-opensubtitles-password"
                autoComplete="new-password"
                data-lpignore="true"
                data-1p-ignore="true"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={INPUT}
              />
            </label>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={busy || !username.trim() || !password}
              className="bg-accent text-accent-fg inline-flex h-10 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold transition-opacity disabled:opacity-50"
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Save
            </button>
            {editing && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setEditing(false)}
                className="h-10 rounded-xl border border-white/10 bg-white/[0.04] px-4 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white disabled:opacity-50"
              >
                Cancel
              </button>
            )}
          </div>
        </form>
      )}

      {error && <p className="text-xs text-red-300">{error}</p>}
      <ConfirmDialog request={question} onClose={() => setQuestion(null)} />
    </section>
  );
}
