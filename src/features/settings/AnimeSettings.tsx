import { useState } from 'react';
import type { AnimeSource, GeneralSettings } from '../../api/settingsApi';
import { SelectMenu } from '../../components/ui/SelectMenu';
import { SettingRow } from '../../components/ui/SettingRow';
import { AnimeMoveDialog } from './AnimeMoveDialog';

export type AnimeSetting = 'animeSeries' | 'animeMovies';

interface AnimeSettingsProps {
  settings: GeneralSettings;
  saving: boolean;
  onUpdate: (patch: Partial<GeneralSettings>) => Promise<boolean>;
}

const SOURCES: { value: AnimeSource; label: string }[] = [
  { value: 'anilist', label: 'AniList' },
  { value: 'tmdb', label: 'TMDB' },
];

/** Whose titles anime has. AniList needs a look at what will change first. */
export function AnimeSettings({ settings, saving, onUpdate }: AnimeSettingsProps) {
  const [asked, setAsked] = useState<AnimeSetting | null>(null);

  const choose = (setting: AnimeSetting, source: string) => {
    if (source === settings[setting]) return;
    if (source === 'anilist') setAsked(setting);
    else void onUpdate({ [setting]: source });
  };
  const row = (setting: AnimeSetting, title: string, help: string) => (
    <SettingRow title={title} help={help} isMenu>
      <SelectMenu
        ariaLabel={title}
        value={settings[setting]}
        options={SOURCES}
        onChange={(source) => choose(setting, source)}
      />
    </SettingRow>
  );

  return (
    <div className="flex flex-col gap-2.5">
      <h2 className="font-display text-base font-bold text-white">Anime</h2>
      <div className="flex flex-col divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-white/[0.02]">
        {row(
          'animeSeries',
          'Anime Series',
          settings.animeSeries === 'anilist' ? 'A card for each AniList entry' : 'A card for each series'
        )}
        {row('animeMovies', 'Anime Movies', 'Names, pictures and details')}
      </div>
      <AnimeMoveDialog
        setting={asked}
        saving={saving}
        onClose={() => setAsked(null)}
        onConfirm={async (setting) => {
          if (await onUpdate({ [setting]: 'anilist' })) setAsked(null);
        }}
      />
    </div>
  );
}
