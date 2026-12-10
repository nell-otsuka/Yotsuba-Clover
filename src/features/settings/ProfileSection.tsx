import { useRef } from 'react';
import { Check, Upload } from 'lucide-react';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { UserAvatar } from '../../components/ui/UserAvatar';
import { ACCENT_PRESETS } from '../../data/accounts';
import { AccentId, CategoryTab, UserAccount } from '../../types';
import { formatRoleLabel } from '../../utils/roles';
import { PasswordCard } from './PasswordCard';

interface ProfileSectionProps {
  currentUser: UserAccount;
  onUpdateProfile: (patch: Partial<UserAccount>) => void;
  onUploadAvatar: (dataUrl: string) => void;
  onRemoveAvatar: () => void;
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<boolean>;
}

export function ProfileSection({
  currentUser,
  onUpdateProfile,
  onUploadAvatar,
  onRemoveAvatar,
  onChangePassword,
}: ProfileSectionProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onUploadAvatar(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <>
      <section className="glass-panel flex flex-col gap-5 rounded-2xl p-5">
        <h2 className="font-display text-base font-bold text-white">Profile</h2>

        <div className="flex flex-wrap items-center gap-4">
          <UserAvatar name={currentUser.displayName} avatarUrl={currentUser.avatarUrl} size="xl" />

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleAvatarUpload}
              className="hidden"
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              className="glass-pill inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-zinc-200"
            >
              <Upload className="h-3.5 w-3.5" />
              Upload Avatar
            </button>
            {currentUser.avatarUrl && (
              <button
                onClick={onRemoveAvatar}
                className="inline-flex h-8 items-center rounded-lg border border-white/10 bg-white/[0.03] px-3 text-xs text-zinc-400 hover:text-zinc-200"
              >
                Use Initial
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-zinc-300">Display Name</span>
            <input
              type="text"
              autoComplete="off"
              value={currentUser.displayName}
              onChange={(e) =>
                onUpdateProfile({
                  displayName: e.target.value || currentUser.username,
                })
              }
              className="h-10 rounded-xl border border-white/10 bg-black/45 px-3 text-sm text-white outline-none focus:border-white/30"
            />
          </label>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-zinc-400">Jellyfin Account</span>
            <div className="flex h-10 items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 text-xs text-zinc-400">
              <span>@{currentUser.username}</span>
              <span className="rounded bg-white/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-zinc-200">
                {formatRoleLabel(currentUser.role)}
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className="glass-panel flex flex-col gap-5 rounded-2xl p-5">
        <div>
          <h2 className="font-display text-base font-bold text-white">Appearance</h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Choose a personal accent color for controls and highlights.
          </p>
        </div>

        <div className="flex flex-col gap-2.5">
          <span className="text-xs font-medium text-zinc-300">Accent Color</span>
          <div className="flex flex-wrap items-center gap-2.5">
            {ACCENT_PRESETS.map((preset) => {
              const selected = currentUser.accent === preset.id;
              return (
                <button
                  key={preset.id}
                  onClick={() => onUpdateProfile({ accent: preset.id as AccentId })}
                  className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                    selected
                      ? 'border-white/30 bg-white/[0.1] text-white'
                      : 'border-white/[0.08] bg-white/[0.02] text-zinc-300 hover:border-white/20 hover:bg-white/[0.06]'
                  }`}
                >
                  <span
                    className="flex h-4 w-4 items-center justify-center rounded-full"
                    style={{ backgroundColor: preset.hex }}
                  >
                    {selected && (
                      <Check className="h-2.5 w-2.5" style={{ color: preset.fg }} strokeWidth={3} />
                    )}
                  </span>
                  {preset.name}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-zinc-300">Default Home Tab</span>
          <div className="flex items-center gap-2">
            {(
              [
                { id: 'anime', label: 'Anime' },
                { id: 'movies', label: 'Movies' },
                { id: 'tv', label: 'TV Shows' },
              ] as { id: CategoryTab; label: string }[]
            ).map((t) => (
              <button
                key={t.id}
                onClick={() => onUpdateProfile({ defaultTab: t.id })}
                className={`rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${
                  currentUser.defaultTab === t.id
                    ? 'bg-accent text-accent-fg border-transparent'
                    : 'border-white/10 bg-white/[0.03] text-zinc-300 hover:bg-white/[0.08]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between gap-4 rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
          <div>
            <div className="text-xs font-medium text-zinc-200">Ambient detail backdrop</div>
            <div className="mt-0.5 text-[11px] text-zinc-500">
              Show softly blurred widescreen cover art behind title details.
            </div>
          </div>
          <ToggleSwitch
            checked={currentUser.detailBackdrop}
            onChange={(next) => onUpdateProfile({ detailBackdrop: next })}
            ariaLabel="Ambient detail backdrop"
          />
        </div>
      </section>

      <PasswordCard onChangePassword={onChangePassword} />
    </>
  );
}
