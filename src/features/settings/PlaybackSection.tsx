import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { UserAccount } from '../../types';
import { canLaunchExternalPlayers } from '../../utils/roles';

interface PlaybackSectionProps {
  currentUser: UserAccount;
  onUpdateUser: (userId: string, patch: Partial<UserAccount>) => void;
}

export function PlaybackSection({ currentUser, onUpdateUser }: PlaybackSectionProps) {
  const showExternalPlayers = canLaunchExternalPlayers(currentUser.role);

  return (
    <>
      <section className="glass-panel flex flex-col gap-5 rounded-2xl p-5">
        <h2 className="font-display text-base font-bold text-white">Playback &amp; Subtitles</h2>

        <div className="flex flex-col divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-white/[0.02]">
          <div className="flex items-center justify-between px-4 py-3">
            <span className="text-xs text-zinc-200">Show subtitles by default</span>
            <ToggleSwitch
              checked={currentUser.preferredSubs !== 'off'}
              onChange={(next) =>
                onUpdateUser(currentUser.id, { preferredSubs: next ? 'always-en' : 'off' })
              }
              ariaLabel="Show subtitles by default"
            />
          </div>
          {(
            [
              { key: 'seekThumbnails', label: 'Show preview thumbnails on seek bar' },
              { key: 'autoPlay', label: 'Autoplay videos on open' },
              { key: 'autoSkipIntro', label: 'Auto-skip anime openings & intros' },
              { key: 'autoNext', label: 'Auto-advance to next episode' },
            ] as const
          ).map((toggle) => (
            <div key={toggle.key} className="flex items-center justify-between px-4 py-3">
              <span className="text-xs text-zinc-200">{toggle.label}</span>
              <ToggleSwitch
                checked={currentUser[toggle.key]}
                onChange={(next) => onUpdateUser(currentUser.id, { [toggle.key]: next })}
                ariaLabel={toggle.label}
              />
            </div>
          ))}
        </div>
      </section>

      {showExternalPlayers && (
        <section className="glass-panel flex flex-col gap-5 rounded-2xl p-5">
          <div>
            <h2 className="font-display text-base font-bold text-white">External Players</h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Desktop-only options for launching videos in your local MPV or Syncplay.exe.
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-zinc-300">Default Player</span>
            <div className="grid max-w-md grid-cols-2 gap-2">
              {(
                [
                  { id: 'web', label: 'Integrated Player' },
                  { id: 'mpv', label: 'External MPV' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  onClick={() => onUpdateUser(currentUser.id, { defaultPlayer: opt.id })}
                  className={`rounded-xl border py-2 text-xs font-semibold transition-colors ${
                    currentUser.defaultPlayer === opt.id
                      ? 'bg-accent text-accent-fg border-transparent'
                      : 'border-white/10 bg-white/[0.03] text-zinc-300 hover:bg-white/[0.08]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-zinc-300">MPV Executable Path</span>
            <input
              type="text"
              autoComplete="off"
              value={currentUser.mpvPath}
              onChange={(e) => onUpdateUser(currentUser.id, { mpvPath: e.target.value })}
              placeholder="C:\Path\To\MPV\mpv.exe"
              className="h-10 rounded-xl border border-white/10 bg-black/45 px-3 font-mono text-xs text-white placeholder:text-zinc-600 outline-none focus:border-white/30"
            />
          </label>

          {currentUser.syncplayEnabled && (
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-zinc-300">Syncplay Executable Path</span>
              <input
                type="text"
                autoComplete="off"
                value={currentUser.syncplayPath}
                onChange={(e) => onUpdateUser(currentUser.id, { syncplayPath: e.target.value })}
                placeholder="C:\Path\To\Syncplay\Syncplay.exe"
                className="h-10 rounded-xl border border-white/10 bg-black/45 px-3 font-mono text-xs text-white placeholder:text-zinc-600 outline-none focus:border-white/30"
              />
            </label>
          )}
        </section>
      )}
    </>
  );
}
