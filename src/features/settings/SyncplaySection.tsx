import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { UserAccount } from '../../types';

interface SyncplaySectionProps {
  currentUser: UserAccount;
  onUpdateUser: (userId: string, patch: Partial<UserAccount>) => void;
}

export function SyncplaySection({ currentUser, onUpdateUser }: SyncplaySectionProps) {
  return (
    <>
      <section className="glass-panel flex flex-col gap-5 rounded-2xl p-5">
        <h2 className="font-display text-base font-bold text-white">Syncplay Room</h2>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-zinc-300">Server Address</span>
            <input
              type="text"
              value={currentUser.syncplayServer}
              onChange={(e) => onUpdateUser(currentUser.id, { syncplayServer: e.target.value })}
              className="h-10 rounded-xl border border-white/10 bg-black/45 px-3 font-mono text-xs text-white outline-none focus:border-white/30"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-zinc-300">Default Room</span>
            <input
              type="text"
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
      </section>

      <section className="glass-panel flex flex-col gap-4 rounded-2xl p-5">
        <div>
          <h2 className="font-display text-base font-bold text-white">External Player Paths</h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Optional add-ons for launching videos in your local MPV or Syncplay.exe.
          </p>
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-zinc-300">MPV Executable Path</span>
          <input
            type="text"
            value={currentUser.mpvPath}
            onChange={(e) => onUpdateUser(currentUser.id, { mpvPath: e.target.value })}
            placeholder="C:\Path\To\MPV\mpv.exe"
            className="h-10 rounded-xl border border-white/10 bg-black/45 px-3 font-mono text-xs text-white placeholder:text-zinc-600 outline-none focus:border-white/30"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-zinc-300">Syncplay Executable Path</span>
          <input
            type="text"
            value={currentUser.syncplayPath}
            onChange={(e) => onUpdateUser(currentUser.id, { syncplayPath: e.target.value })}
            placeholder="C:\Path\To\Syncplay\Syncplay.exe"
            className="h-10 rounded-xl border border-white/10 bg-black/45 px-3 font-mono text-xs text-white placeholder:text-zinc-600 outline-none focus:border-white/30"
          />
        </label>
      </section>
    </>
  );
}
