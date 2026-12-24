import { useState } from 'react';
import { KeyRound, Loader2 } from 'lucide-react';

interface PasswordCardProps {
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<boolean>;
}

export function PasswordCard({ onChangePassword }: PasswordCardProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (newPassword.length < 4) {
      setError('New password must be at least 4 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New passwords do not match.');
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
        <p className="mt-0.5 text-xs text-zinc-400">Update your account password.</p>
      </div>

      <form
        onSubmit={(e) => void handleSubmit(e)}
        autoComplete="off"
        className="flex flex-col gap-3"
      >
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-zinc-400">Current Password</span>
            <input
              type="password"
              name="yotsuba-current-password"
              autoComplete="off"
              data-lpignore="true"
              data-1p-ignore="true"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Leave blank if none"
              className="h-10 rounded-xl border border-white/10 bg-black/45 px-3 text-sm text-white placeholder:text-zinc-600 outline-none focus:border-white/25"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-zinc-400">New Password</span>
            <input
              type="password"
              name="yotsuba-new-password"
              autoComplete="new-password"
              data-lpignore="true"
              data-1p-ignore="true"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="At least 4 characters"
              className="h-10 rounded-xl border border-white/10 bg-black/45 px-3 text-sm text-white placeholder:text-zinc-600 outline-none focus:border-white/25"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-zinc-400">Confirm Password</span>
            <input
              type="password"
              name="yotsuba-confirm-password"
              autoComplete="new-password"
              data-lpignore="true"
              data-1p-ignore="true"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Repeat new password"
              className="h-10 rounded-xl border border-white/10 bg-black/45 px-3 text-sm text-white placeholder:text-zinc-600 outline-none focus:border-white/25"
            />
          </label>
        </div>

        {error && <p className="text-xs text-red-300">{error}</p>}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving || !newPassword || !confirmPassword}
            className="bg-accent text-accent-fg inline-flex h-10 items-center justify-center gap-1.5 rounded-xl px-4 max-sm:w-full text-xs font-semibold transition-colors disabled:opacity-45"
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
