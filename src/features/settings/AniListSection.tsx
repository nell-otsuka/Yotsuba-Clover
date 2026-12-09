import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { NotifyFn } from '../../hooks/useToasts';
import { UserAccount } from '../../types';

interface AniListSectionProps {
  currentUser: UserAccount;
  onUpdateUser: (userId: string, patch: Partial<UserAccount>) => void;
  onNotify: NotifyFn;
}

export function AniListSection({ currentUser, onUpdateUser, onNotify }: AniListSectionProps) {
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
            onClick={() => {
              onUpdateUser(currentUser.id, {
                anilistConnected: false,
                anilistUsername: undefined,
              });
              onNotify('Disconnected AniList', 'Auto-tracking paused');
            }}
            className="rounded-xl border border-red-400/25 bg-red-500/10 px-4 py-2 text-xs font-medium text-red-200 hover:bg-red-500/20"
          >
            Disconnect
          </button>
        ) : (
          <button
            onClick={() => {
              onUpdateUser(currentUser.id, {
                anilistConnected: true,
                anilistUsername: currentUser.displayName,
              });
              onNotify(
                'AniList Connected',
                `Linked as @${currentUser.displayName} · Auto-tracking enabled`,
                'success'
              );
            }}
            className="bg-accent text-accent-fg rounded-xl px-4 py-2 text-xs font-semibold"
          >
            Connect AniList Account
          </button>
        )}
      </div>

      {currentUser.anilistConnected && (
        <>
          <div className="flex items-center justify-between rounded-xl border border-emerald-400/20 bg-emerald-500/10 px-4 py-3 text-xs">
            <span className="font-medium text-emerald-300">
              Connected as @{currentUser.anilistUsername}
            </span>
            <span className="text-emerald-200/70">OAuth2 Token Active</span>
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
