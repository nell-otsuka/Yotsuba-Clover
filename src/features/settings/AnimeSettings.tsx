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

/** Installed series have the seasons of their files, which Sonarr names like TheTVDB. */
const SOURCES: Record<AnimeSetting, { value: AnimeSource; label: string; help: string }[]> = {
  animeSeries: [
    { value: 'anilist', label: 'AniList', help: 'One card per AniList season' },
    {
      value: 'tmdb',
      label: 'TMDB + TVDB',
      help: 'One card per series, TVDB seasons',
    },
  ],
  animeMovies: [
    { value: 'anilist', label: 'AniList', help: 'All details from AniList' },
    { value: 'tmdb', label: 'TMDB', help: 'All details from TMDB' },
  ],
};

/** Whose titles anime has. AniList needs a look at what will change first. */
export function AnimeSettings({ settings, saving, onUpdate }: AnimeSettingsProps) {
  const [asked, setAsked] = useState<AnimeSetting | null>(null);

  const choose = (setting: AnimeSetting, source: string) => {
    if (source === settings[setting]) return;
    if (source === 'anilist') setAsked(setting);
    else void onUpdate({ [setting]: source });
  };
  const row = (setting: AnimeSetting, title: string) => (
    <SettingRow
      title={title}
      help={SOURCES[setting].find(({ value }) => value === settings[setting])?.help}
      isMenu
    >
      <SelectMenu
        ariaLabel={title}
        value={settings[setting]}
        options={SOURCES[setting]}
        onChange={(source) => choose(setting, source)}
      />
    </SettingRow>
  );

  return (
    <div className="flex flex-col gap-2.5">
      <h2 className="font-display text-base font-bold text-white">Anime</h2>
      <div className="flex flex-col divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-white/[0.02]">
        {row('animeSeries', 'Anime Series')}
        {row('animeMovies', 'Anime Movies')}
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
