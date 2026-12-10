import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { UserAccount } from '../../types';

interface PlaybackSectionProps {
  currentUser: UserAccount;
  onUpdateUser: (userId: string, patch: Partial<UserAccount>) => void;
}

export function PlaybackSection({ currentUser, onUpdateUser }: PlaybackSectionProps) {
  return (
    <section className="glass-panel flex flex-col gap-5 rounded-2xl p-5">
      <h2 className="font-display text-base font-bold text-white">Playback &amp; Subtitles</h2>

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

      <div className="flex flex-col divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-white/[0.02]">
        <div className="flex items-center justify-between px-4 py-3">
          <span className="text-xs text-zinc-200">Show English subtitles by default</span>
          <ToggleSwitch
            checked={currentUser.preferredSubs !== 'off'}
            onChange={(next) =>
              onUpdateUser(currentUser.id, { preferredSubs: next ? 'always-en' : 'off' })
            }
            ariaLabel="Show English subtitles by default"
          />
        </div>
        {(
          [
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
  );
}
