import { useState } from 'react';
import { SelectMenu } from '../../components/ui/SelectMenu';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { UserAccount } from '../../types';
import { loadAutoSkipSegments, saveAutoSkipSegments } from '../../utils/skipSegments';
import { SUBTITLE_SIZES } from '../../utils/subtitles';
import { ExternalPlayers } from '../../utils/tauriDesktop';

interface PlaybackSectionProps {
  currentUser: UserAccount;
  onUpdateUser: (userId: string, patch: Partial<UserAccount>) => void;
  externalPlayers: ExternalPlayers | null;
  onChooseExternalPlayer: () => void;
}

export function PlaybackSection({
  currentUser,
  onUpdateUser,
  externalPlayers,
  onChooseExternalPlayer,
}: PlaybackSectionProps) {
  const [autoSkipSegments, setAutoSkipSegments] = useState(() =>
    loadAutoSkipSegments(currentUser.autoSkipSegments)
  );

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
          <div className="flex items-center justify-between px-4 py-3">
            <span className="text-xs text-zinc-200">Subtitle size</span>
            <SelectMenu
              ariaLabel="Subtitle size"
              value={currentUser.subtitleSize}
              options={SUBTITLE_SIZES.map((s) => ({ value: s.id, label: s.label }))}
              onChange={(subtitleSize) => onUpdateUser(currentUser.id, { subtitleSize })}
            />
          </div>
          <div className="flex items-center justify-between px-4 py-3">
            <span className="text-xs text-zinc-200">Keep honorifics in subtitles</span>
            <ToggleSwitch
              checked={currentUser.subtitleHonorifics}
              onChange={(subtitleHonorifics) => onUpdateUser(currentUser.id, { subtitleHonorifics })}
              ariaLabel="Keep honorifics in subtitles"
            />
          </div>
          {(
            [
              { key: 'seekThumbnails', label: 'Show preview thumbnails on seek bar' },
              { key: 'autoPlay', label: 'Autoplay videos on open' },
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
          <div className="flex items-center justify-between px-4 py-3">
            <span className="text-xs text-zinc-200">Skip openings and endings</span>
            <ToggleSwitch
              checked={autoSkipSegments}
              onChange={(next) => {
                setAutoSkipSegments(next);
                saveAutoSkipSegments(next);
              }}
              ariaLabel="Skip openings and endings"
            />
          </div>
        </div>
      </section>

      {externalPlayers && (
        <section className="glass-panel flex flex-col gap-5 rounded-2xl p-5">
          <h2 className="font-display text-base font-bold text-white">External Players</h2>

          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-zinc-300">Default Player</span>
            <div className="grid max-w-md grid-cols-2 gap-2">
              {(
                [
                  { id: 'web', label: 'Integrated Player' },
                  { id: 'mpv', label: 'MPV' },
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

          <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
            <div className="min-w-0">
              <div className="text-xs text-zinc-200">MPV</div>
              <div className="truncate text-[11px] text-zinc-500">
                {externalPlayers.mpv ?? 'Not found'}
              </div>
            </div>
            <button
              onClick={onChooseExternalPlayer}
              className="glass-pill h-8 shrink-0 rounded-lg px-3 text-xs font-medium text-zinc-200 hover:text-white"
            >
              Choose
            </button>
          </div>
        </section>
      )}
    </>
  );
}
