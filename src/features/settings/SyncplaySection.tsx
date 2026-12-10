import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { UserAccount } from '../../types';

interface SyncplaySectionProps {
  currentUser: UserAccount;
  onUpdateUser: (userId: string, patch: Partial<UserAccount>) => void;
}

export function SyncplaySection({ currentUser, onUpdateUser }: SyncplaySectionProps) {
  return (
    <section className="glass-panel flex flex-col gap-5 rounded-2xl p-5">
      <div>
        <h2 className="font-display text-base font-bold text-white">Syncplay</h2>
        <p className="mt-0.5 text-xs text-zinc-400">
          Watch in real-time sync with friends right inside the player. Turn off to hide all
          Syncplay UI.
        </p>
      </div>

      <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
        <span className="text-xs font-medium text-zinc-200">Enable Syncplay</span>
        <ToggleSwitch
          checked={currentUser.syncplayEnabled}
          onChange={(next) => onUpdateUser(currentUser.id, { syncplayEnabled: next })}
          ariaLabel="Enable Syncplay"
        />
      </div>

      {currentUser.syncplayEnabled && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-zinc-300">Server Address</span>
              <input
                type="text"
                autoComplete="off"
                value={currentUser.syncplayServer}
                onChange={(e) => onUpdateUser(currentUser.id, { syncplayServer: e.target.value })}
                className="h-10 rounded-xl border border-white/10 bg-black/45 px-3 font-mono text-xs text-white outline-none focus:border-white/30"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-zinc-300">Default Room</span>
              <input
                type="text"
                autoComplete="off"
                value={currentUser.syncplayRoom}
                onChange={(e) => onUpdateUser(currentUser.id, { syncplayRoom: e.target.value })}
                className="h-10 rounded-xl border border-white/10 bg-black/45 px-3 text-sm text-white outline-none focus:border-white/30"
              />
            </label>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
            <span className="text-xs text-zinc-200">Set Ready automatically when joining room</span>
            <ToggleSwitch
              checked={currentUser.syncplayAutoReady}
              onChange={(next) => onUpdateUser(currentUser.id, { syncplayAutoReady: next })}
              ariaLabel="Auto-ready on join"
            />
          </div>
        </>
      )}
    </section>
  );
}
