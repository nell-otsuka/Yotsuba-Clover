import { GeneralSettings, HostChoices, LibraryUse, MediaLibrary } from '../../api/settingsApi';
import { SelectMenu } from '../../components/ui/SelectMenu';
import { SettingRow } from '../../components/ui/SettingRow';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { useFeatures } from '../../hooks/useFeatures';
import { AniListWay } from './AniListWay';

interface HostSettingsProps {
  settings: GeneralSettings;
  choices: HostChoices;
  onUpdate: (patch: Partial<GeneralSettings>) => void;
}

const LIST =
  'flex flex-col divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-white/[0.02]';

const TYPE_LABELS: Record<MediaLibrary['type'], string> = {
  movies: 'Movies',
  tv: 'TV Shows',
  mixed: 'Movies & TV',
};

const QUALITIES: { value: string; label: string }[] = [
  { value: '2160', label: '4K' },
  { value: '1080', label: '1080p' },
  { value: '720', label: '720p' },
];

/** What an admin chooses once for everyone, in the first setup and in Settings. */
export function HostSettings({ settings, choices, onUpdate }: HostSettingsProps) {
  const features = useFeatures();
  const canDownload = features.canDownload('movie') || features.canDownload('tv');

  return (
    <>
      <div className="flex flex-col gap-2.5">
        <div>
          <h2 className="font-display text-base font-bold text-white">Libraries</h2>
          <p className="mt-0.5 text-xs text-zinc-400">Where each library shows up in the app.</p>
        </div>
        {choices.libraries.length > 0 ? (
          <div className={LIST}>
            {choices.libraries.map((library) => (
              <SettingRow key={library.id} title={library.name} isMenu>
                <SelectMenu<LibraryUse>
                  ariaLabel={library.name}
                  value={library.use}
                  options={[
                    { value: 'normal', label: TYPE_LABELS[library.type] },
                    { value: 'anime', label: 'Anime' },
                    { value: 'hidden', label: 'Hidden' },
                  ]}
                  onChange={(use) =>
                    onUpdate({ libraries: { ...settings.libraries, [library.id]: use } })
                  }
                />
              </SettingRow>
            ))}
          </div>
        ) : (
          <p className="text-xs text-zinc-400">Add a movie or TV library in Jellyfin first.</p>
        )}
      </div>

      <div className="flex flex-col gap-2.5">
        <h2 className="font-display text-base font-bold text-white">
          {canDownload || features.torrents ? 'Subtitles & Downloads' : 'Subtitles'}
        </h2>
        <div className={LIST}>
          <SettingRow title="Subtitle Language" isMenu>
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
          {canDownload && (
            <SettingRow title="Download Quality" isMenu>
              <SelectMenu
                ariaLabel="Download Quality"
                value={String(settings.quality)}
                options={QUALITIES}
                onChange={(quality) =>
                  onUpdate({ quality: Number(quality) as GeneralSettings['quality'] })
                }
              />
            </SettingRow>
          )}
          {features.torrents && (
            <SettingRow title="Keep Seeding" help="Keeps sharing finished downloads">
              <ToggleSwitch
                checked={settings.keepSeeding}
                onChange={(keepSeeding) => onUpdate({ keepSeeding })}
                ariaLabel="Keep Seeding"
              />
            </SettingRow>
          )}
        </div>
      </div>

      {features.anilist && <AniListWay settings={settings} choices={choices} onUpdate={onUpdate} />}
    </>
  );
}
