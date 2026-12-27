import { useState } from 'react';
import { ArrowLeft, ArrowRight, Loader2 } from 'lucide-react';
import { GeneralSettings, HostChoices } from '../../api/settingsApi';
import { BrandIcon } from '../../components/ui/BrandIcon';
import { MediaItem, ServiceHealth, UserAccount } from '../../types';
import { CollectionsList } from '../collections/CollectionsList';
import { LibrariesList } from '../libraries/LibrariesList';
import { ServicesList } from '../services/ServicesList';
import { useFeatures } from '../../hooks/useFeatures';
import { BannerSettings, DownloadSettings } from '../settings/HostSettings';

interface SetupScreenProps {
  settings: GeneralSettings;
  /** Null while they load. */
  choices: HostChoices | null;
  saving: boolean;
  onLoadChoices: () => Promise<void>;
  onLibrariesChanged: () => Promise<void>;
  onServicesChanged: () => void;
  serviceHealth: ServiceHealth[];
  onUpdate: (patch: Partial<GeneralSettings>) => Promise<boolean>;
  items: MediaItem[];
  accounts: UserAccount[];
}

/** Shown once, to the first admin who signs in. Settings has the same parts for later. */
export function SetupScreen({
  settings,
  choices,
  saving,
  onLoadChoices,
  onLibrariesChanged,
  onServicesChanged,
  serviceHealth,
  onUpdate,
  items,
  accounts,
}: SetupScreenProps) {
  const features = useFeatures();
  const [step, setStep] = useState(0);
  // Named and ordered as in Settings
  const steps = [
    { title: 'Services', text: 'Add what you use. The app hides what is missing.' },
    { title: 'Library', text: 'What everyone sees on this server.' },
    {
      title: features.torrents ? 'Downloads & Subtitles' : 'Subtitles',
      text: 'These count for everyone on this server.',
    },
  ];
  const isLast = step === steps.length - 1;

  const go = (next: number) => {
    // Someone may have added a library in Jellyfin meanwhile
    if (next === 1) void onLoadChoices();
    setStep(next);
    window.scrollTo(0, 0);
  };

  return (
    <div className="flex min-h-dvh items-start justify-center bg-[#08080b] px-4 py-8 text-zinc-100 sm:items-center">
      <main className="glass-panel flex w-full max-w-xl flex-col gap-6 rounded-3xl p-5 shadow-2xl sm:p-7">
        <div className="flex flex-col items-center text-center">
          <BrandIcon className="text-accent h-10 w-10" />
          <h1 className="mt-3 font-display text-xl font-bold text-white">{steps[step].title}</h1>
          <p className="mt-1 text-xs text-zinc-400">{steps[step].text}</p>
          <div
            className="mt-4 flex gap-1.5"
            role="img"
            aria-label={`Step ${step + 1} of ${steps.length}`}
          >
            {steps.map(({ title }, index) => (
              <span
                key={title}
                className={`h-1.5 w-8 rounded-full transition-colors ${index <= step ? 'bg-accent' : 'bg-white/10'}`}
              />
            ))}
          </div>
        </div>

        {step === 0 && (
          <ServicesList
            settings={settings}
            onUpdateSettings={onUpdate}
            onChanged={onServicesChanged}
            health={serviceHealth}
          />
        )}
        {step > 0 && !choices && (
          <Loader2 className="mx-auto h-5 w-5 animate-spin text-zinc-500" aria-label="Loading" />
        )}
        {step === 1 && choices && (
          <>
            <LibrariesList
              choices={choices}
              onUpdate={onUpdate}
              onChanged={onLibrariesChanged}
            />
            <CollectionsList
              settings={settings}
              choices={choices}
              items={items}
              accounts={accounts}
              saving={saving}
              onUpdate={onUpdate}
            />
            <BannerSettings settings={settings} onUpdate={onUpdate} />
          </>
        )}
        {step === 2 && choices && (
          <DownloadSettings settings={settings} choices={choices} onUpdate={onUpdate} />
        )}

        <div className={`grid gap-2 ${step > 0 ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {step > 0 && (
            <button
              type="button"
              onClick={() => go(step - 1)}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] text-sm font-semibold text-zinc-200 transition-colors hover:bg-white/[0.08] hover:text-white"
            >
              <ArrowLeft className="h-4 w-4" />
              Back
            </button>
          )}
          <button
            type="button"
            disabled={isLast && saving}
            onClick={() => (isLast ? void onUpdate({ setupDone: true }) : go(step + 1))}
            className="bg-accent text-accent-fg inline-flex h-11 items-center justify-center gap-2 rounded-xl text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            {isLast ? 'Start' : 'Continue'}
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
        <p className="-mt-2 text-center text-[11px] text-zinc-500">
          You can change all of this later in Settings.
        </p>
      </main>
    </div>
  );
}
