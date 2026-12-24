import { GeneralSettings } from '../../api/settingsApi';

interface GeneralSettingsSectionProps {
  isAdmin: boolean;
  settings: GeneralSettings;
  saving: boolean;
  onUpdateBannerRotation: (seconds: number) => void;
}

const ROTATION_OPTIONS = [
  { value: 0, label: 'Off' },
  { value: 5, label: '5s' },
  { value: 8, label: '8s' },
  { value: 12, label: '12s' },
  { value: 15, label: '15s' },
  { value: 20, label: '20s' },
];

export function GeneralSettingsSection({
  isAdmin,
  settings,
  saving,
  onUpdateBannerRotation,
}: GeneralSettingsSectionProps) {
  return (
    <section className="glass-panel flex flex-col gap-5 rounded-2xl p-5">
      <h2 className="font-display text-base font-bold text-white">General</h2>

      <div className="flex flex-col gap-2.5">
        <div>
          <div className="text-xs font-medium text-zinc-200">Banner Rotation</div>
          <div className="mt-0.5 text-[11px] text-zinc-500">
            Time between featured titles on collection pages.
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap sm:items-center">
          {ROTATION_OPTIONS.map((opt) => {
            const active = settings.bannerRotationSec === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                disabled={!isAdmin || saving}
                onClick={() => {
                  if (!active) onUpdateBannerRotation(opt.value);
                }}
                className={`rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors disabled:opacity-60 ${
                  active
                    ? 'bg-accent text-accent-fg border-transparent'
                    : 'border-white/10 bg-white/[0.03] text-zinc-300 hover:bg-white/[0.08]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
