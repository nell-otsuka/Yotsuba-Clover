import { useState } from 'react';
import type { FormEvent } from 'react';
import { KeyRound, Loader2 } from 'lucide-react';

interface PasswordCardProps {
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<boolean>;
}

interface PasswordFieldProps {
  label: string;
  name: string;
  autoComplete: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

function PasswordField({
  label,
  name,
  autoComplete,
  value,
  onChange,
  placeholder,
}: PasswordFieldProps) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-zinc-400">{label}</span>
      <input
        type="password"
        name={name}
        autoComplete={autoComplete}
        data-lpignore="true"
        data-1p-ignore="true"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-10 rounded-xl border border-white/10 bg-black/45 px-3 text-sm text-white placeholder:text-zinc-600 outline-none focus:border-white/25"
      />
    </label>
  );
}

export function PasswordCard({ onChangePassword }: PasswordCardProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    if (newPassword.length < 4) {
      setError('The new password needs at least 4 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('The new passwords do not match');
      return;
    }

    setSaving(true);
    try {
      const ok = await onChangePassword(currentPassword, newPassword);
      if (ok) {
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="glass-panel flex flex-col gap-5 rounded-2xl p-5">
      <div>
        <h2 className="font-display text-base font-bold text-white">Password</h2>
        <p className="mt-0.5 text-xs text-zinc-400">Also changes it in Jellyfin</p>
      </div>

      <form
        onSubmit={(e) => void handleSubmit(e)}
        autoComplete="off"
        className="flex flex-col gap-3"
      >
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          <PasswordField
            label="Current Password"
            name="yotsuba-current-password"
            autoComplete="off"
            value={currentPassword}
            onChange={setCurrentPassword}
            placeholder="Leave blank if none"
          />
          <PasswordField
            label="New Password"
            name="yotsuba-new-password"
            autoComplete="new-password"
            value={newPassword}
            onChange={setNewPassword}
            placeholder="At least 4 characters"
          />
          <PasswordField
            label="Confirm Password"
            name="yotsuba-confirm-password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={setConfirmPassword}
          />
        </div>

        {error && (
          <p role="alert" className="text-xs text-red-300">
            {error}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving || !newPassword || !confirmPassword}
            className="bg-accent text-accent-fg inline-flex h-10 items-center justify-center gap-1.5 rounded-xl px-4 max-sm:w-full text-xs font-semibold transition-colors disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <KeyRound className="h-3.5 w-3.5" />
            )}
            Update Password
          </button>
        </div>
      </form>
    </section>
  );
}
