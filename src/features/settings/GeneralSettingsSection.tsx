import { GeneralSettings } from '../../api/settingsApi';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { useFeatures } from '../../hooks/useFeatures';

interface GeneralSettingsSectionProps {
  isAdmin: boolean;
  settings: GeneralSettings;
  saving: boolean;
  onUpdate: (patch: Partial<GeneralSettings>) => void;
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
  onUpdate,
}: GeneralSettingsSectionProps) {
  const { torrents } = useFeatures();
  return (
    <section className="glass-panel flex flex-col gap-5 rounded-2xl p-5">
      <div className="flex flex-col gap-2.5">
        <div>
          <h2 className="font-display text-base font-bold text-white">Banner Rotation</h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Time between featured titles on collection pages.
          </p>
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
                  if (!active) onUpdate({ bannerRotationSec: opt.value });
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

      {torrents && (
        <div className="flex items-center justify-between gap-4 border-t border-white/[0.06] pt-5">
          <div>
            <h2 className="font-display text-base font-bold text-white">Keep Seeding</h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Finished torrents stay in qBittorrent until its own limits remove them.
            </p>
          </div>
          <ToggleSwitch
            checked={settings.keepSeeding}
            disabled={!isAdmin || saving}
            onChange={(keepSeeding) => onUpdate({ keepSeeding })}
            ariaLabel="Keep Seeding"
          />
        </div>
      )}
    </section>
  );
}
