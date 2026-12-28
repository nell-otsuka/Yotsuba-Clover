import { SelectMenu } from '../../components/ui/SelectMenu';
import { SettingRow } from '../../components/ui/SettingRow';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import type { UserAccount } from '../../types';
import { SUBTITLE_SIZES } from '../../utils/subtitles';

interface PlaybackSectionProps {
  currentUser: UserAccount;
  onUpdateUser: (userId: string, patch: Partial<UserAccount>) => void;
}

type BooleanPlaybackKey =
  | 'subtitleHonorifics'
  | 'subtitleSoundDescriptions'
  | 'seekThumbnails'
  | 'autoPlay'
  | 'autoNext'
  | 'autoSkipSegments'
  | 'skipRecaps';

const PLAYBACK_TOGGLES: { key: BooleanPlaybackKey; title: string; help?: string }[] = [
  { key: 'subtitleHonorifics', title: 'Honorifics', help: 'Keeps -san and -chan in subtitles' },
  {
    key: 'subtitleSoundDescriptions',
    title: 'Sound Descriptions',
    help: 'Shows lines like [door slams]',
  },
  { key: 'seekThumbnails', title: 'Seek Bar Previews', help: 'Small pictures as you move along' },
  { key: 'autoPlay', title: 'Autoplay', help: 'Starts a video as soon as you open it' },
  { key: 'autoNext', title: 'Auto Next Episode' },
  { key: 'autoSkipSegments', title: 'Skip Openings & Endings' },
  {
    key: 'skipRecaps',
    title: 'Skip Recaps',
    help: 'Skips recap episodes and "previously on" segments',
  },
];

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
        {PLAYBACK_TOGGLES.map(({ key, title, help }) => (
          <SettingRow key={key} title={title} help={help}>
            <ToggleSwitch
              checked={currentUser[key]}
              onChange={(next) => onUpdateUser(currentUser.id, { [key]: next })}
              ariaLabel={title}
            />
          </SettingRow>
        ))}
      </div>
    </section>
  );
}
