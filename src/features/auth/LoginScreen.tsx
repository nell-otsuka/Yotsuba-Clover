import { useState } from 'react';
import { ArrowRight, Loader2, Server, Shield } from 'lucide-react';
import { PublicJellyfinUser } from '../../api/authApi';
import { UserAvatar } from '../../components/ui/UserAvatar';
import { UserAccount } from '../../types';
import { formatRoleLabel } from '../../utils/roles';
import { isTauriRuntime, openServerPicker } from '../../utils/tauriDesktop';

interface LoginScreenProps {
  publicUsers: PublicJellyfinUser[];
  onLogin: (username: string, password: string) => Promise<UserAccount>;
}

export function LoginScreen({ publicUsers, onLogin }: LoginScreenProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const submitCredentials = async (user: string, pw: string) => {
    setSubmitting(true);
    setError('');
    try {
      await onLogin(user, pw);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid username or password');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim()) {
      setError('Enter your Jellyfin username');
      return;
    }
    void submitCredentials(username.trim(), password);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#08080b] px-4 text-zinc-100">
      <div className="glass-panel flex w-full max-w-md flex-col gap-6 rounded-3xl p-7 shadow-2xl">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-base font-extrabold text-black">
            M
          </div>
          <h1 className="mt-3 font-display text-xl font-bold text-white">Mieru Stream</h1>
          <p className="mt-1 text-xs text-zinc-400">Sign in with your Jellyfin account</p>
        </div>

        {publicUsers.length > 0 && (
          <>
            <div className="grid grid-cols-2 gap-3">
              {publicUsers.map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => {
                    if (!acc.hasPassword) {
                      void submitCredentials(acc.username, '');
                    } else {
                      setUsername(acc.username);
                    }
                  }}
                  className="group flex flex-col items-center gap-2.5 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 transition-colors hover:border-white/25 hover:bg-white/[0.07]"
                >
                  <UserAvatar
                    name={acc.displayName}
                    avatarUrl={acc.avatarUrl}
                    size="lg"
                    useAccent={false}
                  />
                  <div className="text-center">
                    <div className="text-sm font-semibold text-white">{acc.displayName}</div>
                    <div className="mt-0.5 inline-flex items-center gap-1 text-[10px] uppercase tracking-wider text-zinc-500">
                      {acc.role === 'admin' && <Shield className="h-2.5 w-2.5" />}
                      {formatRoleLabel(acc.role)}
                    </div>
                  </div>
                </button>
              ))}
            </div>

            <div className="flex items-center gap-3 text-[11px] text-zinc-600">
              <div className="h-px flex-1 bg-white/[0.08]" />
              <span>or enter credentials</span>
              <div className="h-px flex-1 bg-white/[0.08]" />
            </div>
          </>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <input
            type="text"
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Jellyfin username"
            className="h-10 rounded-xl border border-white/10 bg-black/50 px-3.5 text-sm text-white placeholder:text-zinc-500 outline-none focus:border-white/30"
          />
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password"
            className="h-10 rounded-xl border border-white/10 bg-black/50 px-3.5 text-sm text-white placeholder:text-zinc-500 outline-none focus:border-white/30"
          />
          {error && <p className="text-xs text-red-300">{error}</p>}
          <button
            type="submit"
            disabled={submitting}
            className="mt-1 inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-white text-sm font-semibold text-black hover:bg-zinc-200 disabled:opacity-60"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <>
                Sign In
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </form>

        {isTauriRuntime() && (
          <button
            type="button"
            onClick={() => void openServerPicker()}
            className="inline-flex items-center justify-center gap-1.5 text-xs text-zinc-500 transition-colors hover:text-zinc-200"
          >
            <Server className="h-3.5 w-3.5" />
            Change server address
          </button>
        )}
      </div>
    </div>
  );
}
