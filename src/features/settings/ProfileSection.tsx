import { useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { Check, Loader2, Trash2, Upload } from 'lucide-react';
import { SettingRow } from '../../components/ui/SettingRow';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { UserAvatar } from '../../components/ui/UserAvatar';
import { ACCENT_PRESETS } from '../../utils/theme';
import type { AccentId, UserAccount } from '../../types';
import { formatRoleLabel, formatUsername } from '../../utils/roles';
import { renderEditableSettingField, useEditableSettingDraft } from './editableSettingField';
import { PasswordCard } from './PasswordCard';

interface ProfileSectionProps {
  currentUser: UserAccount;
  onUpdateProfile: (patch: Partial<UserAccount>) => void;
  onUploadAvatar: (file: File) => Promise<void>;
  onRemoveAvatar: () => void;
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<boolean>;
}

interface AvatarControlsProps {
  displayName: string;
  avatarUrl?: string;
  uploading: boolean;
  onUpload: (e: ChangeEvent<HTMLInputElement>) => void;
  onRemove: () => void;
}

function AvatarControls({
  displayName,
  avatarUrl,
  uploading,
  onUpload,
  onRemove,
}: AvatarControlsProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-wrap items-center gap-4">
      <UserAvatar name={displayName} avatarUrl={avatarUrl} size="xl" />
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={onUpload}
          className="hidden"
        />
        <button
          type="button"
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white disabled:opacity-50"
        >
          {uploading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-400" />
          ) : (
            <Upload className="h-3.5 w-3.5 text-zinc-400" />
          )}
          Upload Picture
        </button>
        {avatarUrl && (
          <button
            type="button"
            onClick={onRemove}
            title="Remove Picture"
            aria-label="Remove Picture"
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-red-300 transition-colors hover:border-red-400/35 hover:bg-red-500/15 hover:text-red-200"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

interface AccentColorPickerProps {
  accent: AccentId;
  onSelect: (accent: AccentId) => void;
}

function AccentColorPicker({ accent, onSelect }: AccentColorPickerProps) {
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between text-xs font-medium">
        <span className="text-zinc-400">Accent Color</span>
        <span className="text-zinc-200 lg:hidden">
          {ACCENT_PRESETS.find((preset) => preset.id === accent)?.name}
        </span>
      </div>
      <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
        {ACCENT_PRESETS.map((preset) => {
          const selected = accent === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              aria-label={preset.name}
              aria-pressed={selected}
              title={preset.name}
              onClick={() => onSelect(preset.id as AccentId)}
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
  );
}

export function ProfileSection({
  currentUser,
  onUpdateProfile,
  onUploadAvatar,
  onRemoveAvatar,
  onChangePassword,
}: ProfileSectionProps) {
  const nameDraft = useEditableSettingDraft(
    currentUser.id,
    currentUser.displayName,
    (trimmed) => {
      const resolved = trimmed || currentUser.username;
      if (resolved !== currentUser.displayName) {
        onUpdateProfile({ displayName: trimmed });
      }
      return resolved;
    }
  );
  const [uploading, setUploading] = useState(false);

  const handleAvatarUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    void onUploadAvatar(file).finally(() => setUploading(false));
  };

  return (
    <>
      <section className="glass-panel flex flex-col gap-5 rounded-2xl p-5">
        <h2 className="font-display text-base font-bold text-white">Profile</h2>

        <AvatarControls
          displayName={currentUser.displayName}
          avatarUrl={currentUser.avatarUrl}
          uploading={uploading}
          onUpload={handleAvatarUpload}
          onRemove={onRemoveAvatar}
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {renderEditableSettingField({ label: 'Display Name', draft: nameDraft })}

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-zinc-400">Username</span>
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
        <h2 className="font-display text-base font-bold text-white">Appearance</h2>

        <AccentColorPicker
          accent={currentUser.accent}
          onSelect={(accent) => onUpdateProfile({ accent })}
        />

        <div className="rounded-xl border border-white/[0.07] bg-white/[0.02]">
          <SettingRow title="Blurred Background" help="Shows the artwork behind title pages">
            <ToggleSwitch
              checked={currentUser.detailBackdrop}
              onChange={(next) => onUpdateProfile({ detailBackdrop: next })}
              ariaLabel="Blurred Background"
            />
          </SettingRow>
        </div>
      </section>

      <PasswordCard onChangePassword={onChangePassword} />
    </>
  );
}
