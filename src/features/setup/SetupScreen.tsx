import { ArrowRight, Loader2 } from 'lucide-react';
import { GeneralSettings, HostChoices } from '../../api/settingsApi';
import { BrandIcon } from '../../components/ui/BrandIcon';
import { useFeatures } from '../../hooks/useFeatures';
import { ALL_SERVICES, SERVICE_NAMES } from '../../utils/features';
import { HostSettings } from '../settings/HostSettings';

interface SetupScreenProps {
  settings: GeneralSettings;
  /** Null while they load. */
  choices: HostChoices | null;
  saving: boolean;
  onUpdate: (patch: Partial<GeneralSettings>) => void;
}

/** Shown once, to the first admin who signs in. */
export function SetupScreen({ settings, choices, saving, onUpdate }: SetupScreenProps) {
  const { services } = useFeatures();
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#08080b] px-4 py-8 text-zinc-100">
      <main className="glass-panel flex w-full max-w-xl flex-col gap-6 rounded-3xl p-5 shadow-2xl sm:p-7">
        <div className="flex flex-col items-center text-center">
          <BrandIcon className="text-accent h-10 w-10" />
          <h1 className="mt-3 font-display text-xl font-bold text-white">Set Up Yotsuba Clover</h1>
          <p className="mt-1 text-xs text-zinc-400">You can change all of this later in Settings</p>
        </div>

        {choices ? (
          <HostSettings settings={settings} choices={choices} onUpdate={onUpdate} />
        ) : (
          <Loader2 className="mx-auto h-5 w-5 animate-spin text-zinc-500" aria-label="Loading" />
        )}

        <div className="flex flex-col gap-2.5">
          <h2 className="font-display text-base font-bold text-white">Services</h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {ALL_SERVICES.map((id) => {
              const isOn = services.includes(id);
              return (
                <div
                  key={id}
                  className="flex h-10 items-center gap-2 rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 text-xs"
                >
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${isOn ? 'bg-emerald-400' : 'bg-zinc-600'}`}
                  />
                  <span className={`truncate ${isOn ? 'text-zinc-200' : 'text-zinc-500'}`}>
                    {SERVICE_NAMES[id]}
                    <span className="sr-only">{isOn ? ' On' : ' Off'}</span>
                  </span>
                </div>
              );
            })}
          </div>
          {services.length < ALL_SERVICES.length && (
            <p className="text-xs text-zinc-500">
              Grey services are not in use. Add their address to the .env file to turn them on.
            </p>
          )}
        </div>

        <button
          type="button"
          disabled={saving || !choices}
          onClick={() => onUpdate({ setupDone: true })}
          className="bg-accent text-accent-fg inline-flex h-11 items-center justify-center gap-2 rounded-xl text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-60"
        >
          Start
          <ArrowRight className="h-4 w-4" />
        </button>
      </main>
    </div>
  );
}
