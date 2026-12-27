import { useEffect, useState } from 'react';
import { ArrowRight, Loader2, Server } from 'lucide-react';
import { BrandIcon } from '../../components/ui/BrandIcon';
import { getAuthSetup, saveJellyfinAddress } from '../../hooks/useServices';
import type { UserAccount } from '../../types';
import { isTauriRuntime, openServerPicker } from '../../utils/tauriDesktop';

interface LoginScreenProps {
  onLogin: (username: string, password: string) => Promise<UserAccount>;
}

export function LoginScreen({ onLogin }: LoginScreenProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  /** Only on a new server that does not know where Jellyfin is. */
  const [needsJellyfin, setNeedsJellyfin] = useState(false);
  const [isNew, setIsNew] = useState(false);
  const [address, setAddress] = useState('');

  useEffect(() => {
    let active = true;
    getAuthSetup()
      .then((setup) => {
        if (!active) return;
        setIsNew(setup.isNew);
        setNeedsJellyfin(setup.needsJellyfin);
        setAddress(setup.found);
      })
      .catch(() => {
        // Keep the sign-in form usable if the setup probe fails
      });
    return () => {
      active = false;
    };
  }, []);

  const saveJellyfin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      await saveJellyfinAddress(address);
      setNeedsJellyfin(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Not saved');
    } finally {
      setSubmitting(false);
    }
  };

  const submitCredentials = async (user: string, pw: string) => {
    setSubmitting(true);
    setError('');
    try {
      await onLogin(user, pw);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Wrong username or password');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim()) {
      setError('Enter your username');
      return;
    }
    void submitCredentials(username.trim(), password);
  };

  return (
    <div className="flex min-h-dvh items-center justify-center bg-obsidian px-4 text-zinc-100">
      <div className="glass-panel flex w-full max-w-md flex-col gap-6 rounded-3xl p-7 shadow-2xl">
        <div className="flex flex-col items-center text-center">
          <BrandIcon className="h-10 w-10 text-brand" />
          <h1 className="mt-3 font-display text-xl font-bold text-white">
            {needsJellyfin ? 'Where Is Jellyfin?' : 'Yotsuba Clover'}
          </h1>
          <p className="mt-1 text-xs text-zinc-400">
            {needsJellyfin
              ? 'Enter the address of your Jellyfin server'
              : isNew
                ? 'Sign in with a Jellyfin admin account to set up Yotsuba'
                : 'Sign in with your Jellyfin account'}
          </p>
        </div>

        {needsJellyfin ? (
          <form onSubmit={(e) => void saveJellyfin(e)} className="flex flex-col gap-3">
            <input
              type="text"
              inputMode="url"
              autoCapitalize="none"
              spellCheck={false}
              aria-label="Address of Jellyfin"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="http://my-server:8096"
              className="h-10 rounded-xl border border-white/10 bg-black/45 px-3 text-sm text-white placeholder:text-zinc-600 outline-none focus:border-white/25"
            />
            {error && <p className="text-xs text-red-300">{error}</p>}
            <button
              type="submit"
              disabled={submitting || !address.trim()}
              className="mt-1 inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-white text-sm font-semibold text-black transition-colors hover:bg-zinc-200 disabled:opacity-50"
            >
              Continue
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ArrowRight className="h-4 w-4" />
              )}
            </button>
          </form>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-3">
            <input
              type="text"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Username"
              className="h-10 rounded-xl border border-white/10 bg-black/45 px-3 text-sm text-white placeholder:text-zinc-600 outline-none focus:border-white/25"
            />
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              className="h-10 rounded-xl border border-white/10 bg-black/45 px-3 text-sm text-white placeholder:text-zinc-600 outline-none focus:border-white/25"
            />
            {error && <p className="text-xs text-red-300">{error}</p>}
            <button
              type="submit"
              disabled={submitting}
              className="mt-1 inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-white text-sm font-semibold text-black transition-colors hover:bg-zinc-200 disabled:opacity-50"
            >
              Sign In
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ArrowRight className="h-4 w-4" />
              )}
            </button>
          </form>
        )}

        {isTauriRuntime() && (
          <button
            type="button"
            onClick={() => void openServerPicker()}
            className="inline-flex items-center justify-center gap-1.5 text-xs text-zinc-300 transition-colors hover:text-white"
          >
            <Server className="h-3.5 w-3.5" />
            Change Server Address
          </button>
        )}
      </div>
    </div>
  );
}
