import { FolderOpen } from 'lucide-react';
import { SelectMenu } from '../../components/ui/SelectMenu';
import { SettingRow } from '../../components/ui/SettingRow';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { UserAccount } from '../../types';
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
  return (
    <>
      <section className="glass-panel flex flex-col gap-5 rounded-2xl p-5">
        <div className="flex flex-col divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-white/[0.02]">
          <SettingRow title="Subtitles by Default">
            <ToggleSwitch
              checked={currentUser.preferredSubs !== 'off'}
              onChange={(next) =>
                onUpdateUser(currentUser.id, { preferredSubs: next ? 'on' : 'off' })
              }
              ariaLabel="Subtitles by Default"
            />
          </SettingRow>
          <SettingRow title="Subtitle Size" isMenu>
            <SelectMenu
              ariaLabel="Subtitle Size"
              value={currentUser.subtitleSize}
              options={SUBTITLE_SIZES.map((s) => ({ value: s.id, label: s.label }))}
              onChange={(subtitleSize) => onUpdateUser(currentUser.id, { subtitleSize })}
            />
          </SettingRow>
          <SettingRow title="Honorifics" help="For example -san and -chan">
            <ToggleSwitch
              checked={currentUser.subtitleHonorifics}
              onChange={(next) => onUpdateUser(currentUser.id, { subtitleHonorifics: next })}
              ariaLabel="Honorifics"
            />
          </SettingRow>
          <SettingRow title="Sound Descriptions" help="For example [door slams]">
            <ToggleSwitch
              checked={currentUser.subtitleSoundDescriptions}
              onChange={(next) => onUpdateUser(currentUser.id, { subtitleSoundDescriptions: next })}
              ariaLabel="Sound Descriptions"
            />
          </SettingRow>
          <SettingRow title="Seek Bar Previews" help="Small pictures as you move along">
            <ToggleSwitch
              checked={currentUser.seekThumbnails}
              onChange={(next) => onUpdateUser(currentUser.id, { seekThumbnails: next })}
              ariaLabel="Seek Bar Previews"
            />
          </SettingRow>
          <SettingRow title="Autoplay" help="Starts a video as soon as you open it">
            <ToggleSwitch
              checked={currentUser.autoPlay}
              onChange={(next) => onUpdateUser(currentUser.id, { autoPlay: next })}
              ariaLabel="Autoplay"
            />
          </SettingRow>
          <SettingRow title="Auto Next Episode">
            <ToggleSwitch
              checked={currentUser.autoNext}
              onChange={(next) => onUpdateUser(currentUser.id, { autoNext: next })}
              ariaLabel="Auto Next Episode"
            />
          </SettingRow>
          <SettingRow title="Skip Openings & Endings">
            <ToggleSwitch
              checked={currentUser.autoSkipSegments}
              onChange={(next) => onUpdateUser(currentUser.id, { autoSkipSegments: next })}
              ariaLabel="Skip Openings & Endings"
            />
          </SettingRow>
        </div>
      </section>

      {externalPlayers && (
        <section className="glass-panel flex flex-col gap-5 rounded-2xl p-5">
          <div>
            <h2 className="font-display text-base font-bold text-white">External Players</h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Play videos in MPV, if it is installed on this computer.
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
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white"
            >
              <FolderOpen className="h-3.5 w-3.5 text-zinc-400" />
              Choose
            </button>
          </div>
        </section>
      )}
    </>
  );
}
