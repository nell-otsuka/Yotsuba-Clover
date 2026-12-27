import { useState } from 'react';
import { ArrowLeft, ArrowRight, Loader2 } from 'lucide-react';
import { GeneralSettings, HostChoices } from '../../api/settingsApi';
import { BrandIcon } from '../../components/ui/BrandIcon';
import { MediaItem, ServiceHealth, UserAccount } from '../../types';
import { CollectionsList } from '../collections/CollectionsList';
import { ServicesList } from '../services/ServicesList';
import { DownloadSettings, LibrarySettings } from '../settings/HostSettings';
import { MediaFolderSetting } from '../settings/MediaFolderSetting';

interface SetupScreenProps {
  settings: GeneralSettings;
  /** Null while they load. */
  choices: HostChoices | null;
  saving: boolean;
  onLoadChoices: () => Promise<void>;
  onServicesChanged: () => void;
  serviceHealth: ServiceHealth[];
  onUpdate: (patch: Partial<GeneralSettings>) => Promise<boolean>;
  items: MediaItem[];
  accounts: UserAccount[];
}

const STEPS = [
  { title: 'What Do You Use?', text: 'The app hides what is missing.' },
  { title: 'Your Libraries', text: 'Every collection gets its own page.' },
  { title: 'Your Preferences', text: 'These count for everyone on this server.' },
];

/** Shown once, to the first admin who signs in. Settings has the same parts for later. */
export function SetupScreen({
  settings,
  choices,
  saving,
  onLoadChoices,
  onServicesChanged,
  serviceHealth,
  onUpdate,
  items,
  accounts,
}: SetupScreenProps) {
  const [step, setStep] = useState(0);
  const isLast = step === STEPS.length - 1;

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
          <h1 className="mt-3 font-display text-xl font-bold text-white">{STEPS[step].title}</h1>
          <p className="mt-1 text-xs text-zinc-400">{STEPS[step].text}</p>
          <div
            className="mt-4 flex gap-1.5"
            role="img"
            aria-label={`Step ${step + 1} of ${STEPS.length}`}
          >
            {STEPS.map(({ title }, index) => (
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
            <LibrarySettings settings={settings} choices={choices} onUpdate={onUpdate} />
            <CollectionsList
              settings={settings}
              choices={choices}
              items={items}
              accounts={accounts}
              saving={saving}
              onUpdate={onUpdate}
            />
          </>
        )}
        {step === 2 && choices && (
          <>
            <DownloadSettings settings={settings} choices={choices} onUpdate={onUpdate} />
            <MediaFolderSetting />
          </>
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
