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

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-zinc-300">Default Player</span>
          <div className="flex gap-2">
            {(
              [
                { id: 'web', label: 'Integrated Player' },
                { id: 'mpv', label: 'External MPV' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                onClick={() => onUpdateUser(currentUser.id, { defaultPlayer: opt.id })}
                className={`flex-1 rounded-xl border py-2 text-xs font-semibold transition-colors ${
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

        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-zinc-300">Preferred Audio</span>
          <div className="flex gap-2">
            {(
              [
                { id: 'original', label: 'Original / JP' },
                { id: 'english', label: 'English Dub' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                onClick={() => onUpdateUser(currentUser.id, { preferredAudio: opt.id })}
                className={`flex-1 rounded-xl border py-2 text-xs font-semibold transition-colors ${
                  currentUser.preferredAudio === opt.id
                    ? 'bg-accent text-accent-fg border-transparent'
                    : 'border-white/10 bg-white/[0.03] text-zinc-300 hover:bg-white/[0.08]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-xs font-medium text-zinc-300">Subtitle Behavior</span>
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'always-en', label: 'Always ON (English)' },
              { id: 'forced', label: 'Forced Only' },
              { id: 'off', label: 'Off by Default' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              onClick={() => onUpdateUser(currentUser.id, { preferredSubs: opt.id })}
              className={`rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${
                currentUser.preferredSubs === opt.id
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
