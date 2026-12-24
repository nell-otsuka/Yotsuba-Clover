import { useEffect, useRef, useState } from 'react';
import { Check, Upload } from 'lucide-react';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { UserAvatar } from '../../components/ui/UserAvatar';
import { ACCENT_PRESETS } from '../../data/accounts';
import { AccentId, UserAccount } from '../../types';
import { formatRoleLabel, formatUsername } from '../../utils/roles';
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
  const cancelingRef = useRef(false);
  const [nameDraft, setNameDraft] = useState(currentUser.displayName);

  useEffect(() => {
    setNameDraft(currentUser.displayName);
  }, [currentUser.id, currentUser.displayName]);

  const commitDisplayName = () => {
    if (cancelingRef.current) {
      cancelingRef.current = false;
      return;
    }
    const trimmed = nameDraft.trim();
    const resolved = trimmed || currentUser.username;
    setNameDraft(resolved);
    if (resolved !== currentUser.displayName) {
      onUpdateProfile({ displayName: trimmed });
    }
  };

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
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
              className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white"
            >
              <Upload className="h-3.5 w-3.5 text-zinc-400" />
              Upload Avatar
            </button>
            {currentUser.avatarUrl && (
              <button
                onClick={onRemoveAvatar}
                className="inline-flex h-8 items-center rounded-xl border border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white"
              >
                Use Initial
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-zinc-400">Display Name</span>
            <input
              type="text"
              autoComplete="off"
              data-lpignore="true"
              data-1p-ignore="true"
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={commitDisplayName}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                  cancelingRef.current = true;
                  setNameDraft(currentUser.displayName);
                  e.currentTarget.blur();
                }
              }}
              className="h-10 rounded-xl border border-white/10 bg-black/45 px-3 text-sm text-white outline-none focus:border-white/25"
            />
          </label>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-zinc-400">Account</span>
            <div className="flex h-10 items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 text-xs text-zinc-400">
              <span>@{formatUsername(currentUser.username)}</span>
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
          <div className="flex items-center justify-between text-xs font-medium">
            <span className="text-zinc-400">Accent Color</span>
            <span className="text-zinc-200 lg:hidden">
              {ACCENT_PRESETS.find((preset) => preset.id === currentUser.accent)?.name}
            </span>
          </div>
          <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
            {ACCENT_PRESETS.map((preset) => {
              const selected = currentUser.accent === preset.id;
              return (
                <button
                  key={preset.id}
                  aria-label={preset.name}
                  aria-pressed={selected}
                  title={preset.name}
                  onClick={() => onUpdateProfile({ accent: preset.id as AccentId })}
                  className={`flex h-11 flex-col items-center justify-center gap-1.5 rounded-xl border text-[11px] font-medium transition-colors lg:h-16 ${
                    selected
                      ? 'border-white/30 bg-white/[0.1] text-white'
                      : 'border-white/[0.08] bg-white/[0.02] text-zinc-300 hover:border-white/20 hover:bg-white/[0.06]'
                  }`}
                >
                  <span
                    className="flex h-5 w-5 items-center justify-center rounded-full"
                    style={{ backgroundColor: preset.hex }}
                  >
                    {selected && (
                      <Check className="h-3 w-3" style={{ color: preset.fg }} strokeWidth={3} />
                    )}
                  </span>
                  <span className="hidden lg:inline">{preset.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
          <div>
            <div className="text-xs font-medium text-zinc-200">Ambient Backdrop</div>
            <div className="mt-0.5 text-[11px] text-zinc-500">
              Show softly blurred widescreen cover art behind title details.
            </div>
          </div>
          <ToggleSwitch
            checked={currentUser.detailBackdrop}
            onChange={(next) => onUpdateProfile({ detailBackdrop: next })}
            ariaLabel="Ambient Backdrop"
          />
        </div>
      </section>

      <PasswordCard onChangePassword={onChangePassword} />
    </>
  );
}
