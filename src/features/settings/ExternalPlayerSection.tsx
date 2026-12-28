import { FolderOpen } from 'lucide-react';
import type { UserAccount } from '../../types';
import type { ExternalPlayers } from '../../utils/tauriDesktop';

interface ExternalPlayerSectionProps {
  currentUser: UserAccount;
  onUpdateUser: (patch: Partial<UserAccount>) => void;
  externalPlayers: ExternalPlayers;
  onChooseExternalPlayer: () => void;
}

/** Which player the desktop app opens videos in. */
export function ExternalPlayerSection({
  currentUser,
  onUpdateUser,
  externalPlayers,
  onChooseExternalPlayer,
}: ExternalPlayerSectionProps) {
  return (
    <section className="glass-panel flex flex-col gap-5 rounded-2xl p-5">
      <div>
        <h2 className="font-display text-base font-bold text-white">Player</h2>
        <p className="mt-0.5 text-xs text-zinc-400">
          Subtitle Size, Honorifics, Sound Descriptions and Seek Bar Previews do not work in MPV.
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-xs font-medium text-zinc-400">Default Player</span>
        <div className="grid max-w-md grid-cols-2 gap-2">
          {(
            [
              { id: 'web', label: 'Built-In Player' },
              { id: 'mpv', label: 'MPV' },
            ] as const
          ).map((opt) => (
            <button
              type="button"
              key={opt.id}
              aria-pressed={currentUser.defaultPlayer === opt.id}
              onClick={() => onUpdateUser({ defaultPlayer: opt.id })}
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

      <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
        <div className="min-w-0">
          <div className="text-xs text-zinc-200">MPV</div>
          <div className="truncate text-[11px] text-zinc-500">
            {externalPlayers.mpv ?? 'Not found'}
          </div>
        </div>
        <button
          type="button"
          onClick={onChooseExternalPlayer}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white"
        >
          <FolderOpen className="h-3.5 w-3.5 text-zinc-400" />
          Choose MPV
        </button>
      </div>
    </section>
  );
}
