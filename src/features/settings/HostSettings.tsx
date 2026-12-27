import { GeneralSettings, HostChoices } from '../../api/settingsApi';
import { SelectMenu } from '../../components/ui/SelectMenu';
import { SettingRow } from '../../components/ui/SettingRow';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { useFeatures } from '../../hooks/useFeatures';
import { MediaFolderSetting } from './MediaFolderSetting';

interface HostSettingsProps {
  settings: GeneralSettings;
  choices: HostChoices;
  onUpdate: (patch: Partial<GeneralSettings>) => void;
}

const LIST =
  'flex flex-col divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-white/[0.02]';

const QUALITIES: { value: string; label: string }[] = [
  { value: '2160', label: '4K' },
  { value: '1080', label: '1080p' },
  { value: '720', label: '720p' },
];

const ROTATIONS: { value: string; label: string }[] = [
  { value: '0', label: 'Off' },
  ...[5, 8, 12, 15, 20].map((sec) => ({ value: String(sec), label: `${sec} Seconds` })),
];

/** How the banner at the top of the start page behaves. */
export function BannerSettings({ settings, onUpdate }: Omit<HostSettingsProps, 'choices'>) {
  return (
    <div className="flex flex-col gap-2.5">
      <h2 className="font-display text-base font-bold text-white">Banner</h2>
      <div className={LIST}>
        <SettingRow title="Rotation" help="How long each title stays at the top" isMenu>
          <SelectMenu
            ariaLabel="Rotation"
            value={String(settings.bannerRotationSec)}
            options={ROTATIONS}
            onChange={(sec) => onUpdate({ bannerRotationSec: Number(sec) })}
          />
        </SettingRow>
      </div>
    </div>
  );
}

/** Downloads only when this host has them, then subtitles. */
export function DownloadSettings({ settings, choices, onUpdate }: HostSettingsProps) {
  const features = useFeatures();
  const canDownload = features.canDownload('movie') || features.canDownload('tv');
  return (
    <>
      {features.torrents && (
        <div className="flex flex-col gap-2.5">
          <h2 className="font-display text-base font-bold text-white">Downloads</h2>
          <div className={LIST}>
            {canDownload && (
              <SettingRow title="Quality" help="Releases of this quality come first" isMenu>
                <SelectMenu
                  ariaLabel="Quality"
                  value={String(settings.quality)}
                  options={QUALITIES}
                  onChange={(quality) =>
                    onUpdate({ quality: Number(quality) as GeneralSettings['quality'] })
                  }
                />
              </SettingRow>
            )}
            <SettingRow title="Keep Seeding" help="Keeps sharing finished downloads">
              <ToggleSwitch
                checked={settings.keepSeeding}
                onChange={(keepSeeding) => onUpdate({ keepSeeding })}
                ariaLabel="Keep Seeding"
              />
            </SettingRow>
          </div>
        </div>
      )}
      {canDownload && <MediaFolderSetting />}
      <div className="flex flex-col gap-2.5">
        <h2 className="font-display text-base font-bold text-white">Subtitles</h2>
        <div className={LIST}>
          <SettingRow title="Language" isMenu>
            <SelectMenu
              ariaLabel="Subtitle Language"
              value={settings.subtitleLanguage}
              options={choices.languages.map((l) => ({ value: l.code, label: l.name }))}
              onChange={(subtitleLanguage) => onUpdate({ subtitleLanguage })}
            />
          </SettingRow>
          {features.subtitleSearch && (
            <SettingRow title="Fix Out-of-Sync Subtitles" help="Corrects them or finds better ones">
              <ToggleSwitch
                checked={settings.checkSubtitles}
                onChange={(checkSubtitles) => onUpdate({ checkSubtitles })}
                ariaLabel="Fix Out-of-Sync Subtitles"
              />
            </SettingRow>
          )}
        </div>
      </div>
    </>
  );
}
