import { SelectMenu } from '../../components/ui/SelectMenu';
import { SettingRow } from '../../components/ui/SettingRow';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import type { UserAccount } from '../../types';
import { SUBTITLE_SIZES } from '../../utils/subtitles';

interface PlaybackSectionProps {
  currentUser: UserAccount;
  onUpdateUser: (userId: string, patch: Partial<UserAccount>) => void;
}

export function PlaybackSection({ currentUser, onUpdateUser }: PlaybackSectionProps) {
  return (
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
        <SettingRow title="Honorifics" help="Keeps -san and -chan in subtitles">
          <ToggleSwitch
            checked={currentUser.subtitleHonorifics}
            onChange={(next) => onUpdateUser(currentUser.id, { subtitleHonorifics: next })}
            ariaLabel="Honorifics"
          />
        </SettingRow>
        <SettingRow title="Sound Descriptions" help="Shows lines like [door slams]">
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
        <SettingRow
          title="Skip Recaps"
          help='Skips recap episodes and "previously on" segments'
        >
          <ToggleSwitch
            checked={currentUser.skipRecaps}
            onChange={(next) => onUpdateUser(currentUser.id, { skipRecaps: next })}
            ariaLabel="Skip Recaps"
          />
        </SettingRow>
      </div>
    </section>
  );
}
