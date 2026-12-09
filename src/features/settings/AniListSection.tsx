import { useState } from 'react';
import { ExternalLink, Loader2 } from 'lucide-react';
import { anilistApi } from '../../api/anilistApi';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { NotifyFn } from '../../hooks/useToasts';
import { UserAccount } from '../../types';

interface AniListSectionProps {
  currentUser: UserAccount;
  onUpdateUser: (userId: string, patch: Partial<UserAccount>) => void;
  onNotify: NotifyFn;
}

export function AniListSection({ currentUser, onUpdateUser, onNotify }: AniListSectionProps) {
  const [tokenInput, setTokenInput] = useState('');
  const [showTokenBox, setShowTokenBox] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenInput.trim()) return;
    setBusy(true);
    try {
      const res = await anilistApi.connect(tokenInput.trim());
      onUpdateUser(currentUser.id, {
        anilistConnected: true,
        anilistUsername: res.username,
      });
      setTokenInput('');
      setShowTokenBox(false);
      onNotify('AniList Connected', `Verified as @${res.username} · Auto-sync enabled`, 'success');
    } catch (err) {
      onNotify(
        'AniList Verification Failed',
        err instanceof Error ? err.message : 'Check your access token',
        'warning'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    try {
      await anilistApi.disconnect();
      onUpdateUser(currentUser.id, {
        anilistConnected: false,
        anilistUsername: undefined,
      });
      onNotify('Disconnected AniList', 'Auto-tracking paused & token cleared');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="glass-panel flex flex-col gap-5 rounded-2xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-bold text-white">AniList Integration</h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Automatically updates your AniList progress whenever you watch an anime episode or
            movie.
          </p>
        </div>

        {currentUser.anilistConnected ? (
          <button
            disabled={busy}
            onClick={() => void handleDisconnect()}
            className="rounded-xl border border-red-400/25 bg-red-500/10 px-4 py-2 text-xs font-medium text-red-200 hover:bg-red-500/20 disabled:opacity-50"
          >
            Disconnect
          </button>
        ) : (
          <button
            onClick={() => setShowTokenBox((v) => !v)}
            className="bg-accent text-accent-fg rounded-xl px-4 py-2 text-xs font-semibold"
          >
            Connect AniList Account
          </button>
        )}
      </div>

      {!currentUser.anilistConnected && showTokenBox && (
        <form
          onSubmit={(e) => void handleConnect(e)}
          className="flex flex-col gap-3 rounded-xl border border-white/10 bg-black/40 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-zinc-200">Paste your AniList OAuth2 Access Token</span>
            <a
              href="https://anilist.co/settings/developer"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-white hover:underline"
            >
              AniList Developer Settings
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="password"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder="eyJ0eXAiOiJKV1QiLCJhbGci..."
              className="h-9 flex-1 rounded-lg border border-white/10 bg-black/50 px-3 font-mono text-xs text-white placeholder:text-zinc-600 outline-none focus:border-white/25"
            />
            <button
              type="submit"
              disabled={busy || !tokenInput.trim()}
              className="bg-accent text-accent-fg inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-4 text-xs font-semibold disabled:opacity-50"
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Verify &amp; Link
            </button>
          </div>
          <p className="text-[11px] text-zinc-500">
            Stored locally on your homeserver in <code>server/data/users.json</code> and never sent
            back to browsers.
          </p>
        </form>
      )}

      {currentUser.anilistConnected && (
        <>
          <div className="flex items-center justify-between rounded-xl border border-emerald-400/20 bg-emerald-500/10 px-4 py-3 text-xs">
            <span className="font-medium text-emerald-300">
              Connected as @{currentUser.anilistUsername}
            </span>
            <span className="text-emerald-200/70">GraphQL Sync Active</span>
          </div>

          <div className="flex flex-col divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-white/[0.02]">
            <div className="flex items-center justify-between px-4 py-3">
              <span className="text-xs text-zinc-200">Auto-update AniList episode progress</span>
              <ToggleSwitch
                checked={currentUser.anilistAutoSync}
                onChange={(next) => onUpdateUser(currentUser.id, { anilistAutoSync: next })}
                ariaLabel="Auto-update AniList"
              />
            </div>

            <div className="flex items-center justify-between gap-4 px-4 py-3">
              <span className="text-xs text-zinc-200">Mark watched threshold</span>
              <select
                value={currentUser.anilistThresholdPct}
                onChange={(e) =>
                  onUpdateUser(currentUser.id, {
                    anilistThresholdPct: Number(e.target.value),
                  })
                }
                className="rounded-lg border border-white/10 bg-[#0e0e13] px-2.5 py-1 text-xs text-zinc-200 outline-none"
              >
                <option value={75}>75% watched</option>
                <option value={85}>85% watched</option>
                <option value={90}>90% watched</option>
              </select>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
