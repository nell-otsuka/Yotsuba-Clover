import { useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowRight, Loader2, Server } from 'lucide-react';
import { BrandIcon } from '../../components/ui/BrandIcon';
import { useLogin } from '../../hooks/useLogin';
import type { UserAccount } from '../../types';
import { isTauriRuntime, openServerPicker } from '../../utils/tauriDesktop';

interface LoginScreenProps {
  onLogin: (username: string, password: string) => Promise<UserAccount>;
}

const INPUT_CLASS =
  'h-10 rounded-xl border border-white/10 bg-black/45 px-3 text-sm text-white placeholder:text-zinc-600 outline-none focus:border-white/25';

function SubmitButton({
  label,
  submitting,
  disabled,
}: {
  label: string;
  submitting: boolean;
  disabled: boolean;
}) {
  return (
    <button
      type="submit"
      disabled={disabled}
      className="mt-1 inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-white text-sm font-semibold text-black transition-colors hover:bg-zinc-200 disabled:opacity-50"
    >
      {label}
      {submitting ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <ArrowRight className="h-4 w-4" />
      )}
    </button>
  );
}

interface JellyfinAddressFormProps {
  address: string;
  error: string;
  submitting: boolean;
  onChangeAddress: (value: string) => void;
  onSubmit: (e: FormEvent) => void;
}

function FormError({ error }: { error: string }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-xs text-red-300">
      {error}
    </p>
  );
}

function JellyfinAddressForm({
  address,
  error,
  submitting,
  onChangeAddress,
  onSubmit,
}: JellyfinAddressFormProps) {
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <input
        type="text"
        inputMode="url"
        autoCapitalize="none"
        spellCheck={false}
        aria-label="Address of Jellyfin"
        value={address}
        onChange={(e) => onChangeAddress(e.target.value)}
        placeholder="http://my-server:8096"
        className={INPUT_CLASS}
      />
      <FormError error={error} />
      <SubmitButton
        label="Continue"
        submitting={submitting}
        disabled={submitting || !address.trim()}
      />
    </form>
  );
}

interface CredentialsFormProps {
  username: string;
  password: string;
  error: string;
  submitting: boolean;
  onChangeUsername: (value: string) => void;
  onChangePassword: (value: string) => void;
  onSubmit: (e: FormEvent) => void;
}

function CredentialsForm({
  username,
  password,
  error,
  submitting,
  onChangeUsername,
  onChangePassword,
  onSubmit,
}: CredentialsFormProps) {
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <input
        type="text"
        aria-label="Username"
        autoComplete="username"
        value={username}
        onChange={(e) => onChangeUsername(e.target.value)}
        placeholder="Username"
        className={INPUT_CLASS}
      />
      <input
        type="password"
        aria-label="Password"
        autoComplete="current-password"
        value={password}
        onChange={(e) => onChangePassword(e.target.value)}
        placeholder="Password"
        className={INPUT_CLASS}
      />
      <FormError error={error} />
      <SubmitButton label="Sign In" submitting={submitting} disabled={submitting} />
    </form>
  );
}

export function LoginScreen({ onLogin }: LoginScreenProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const login = useLogin(onLogin);
  const { submitting, error, needsJellyfin, isNew, address } = login;

  const subtitle = needsJellyfin
    ? 'Enter the address of your Jellyfin server'
    : isNew
      ? 'Sign in with a Jellyfin admin account to set up Yotsuba'
      : 'Sign in with your Jellyfin account';

  return (
    <div className="flex min-h-dvh items-center justify-center bg-obsidian px-4 text-zinc-100">
      <main className="glass-panel flex w-full max-w-md flex-col gap-6 rounded-3xl p-7 shadow-2xl">
        <div className="flex flex-col items-center text-center">
          <BrandIcon className="h-10 w-10 text-brand" />
          <h1 className="mt-3 font-display text-xl font-bold text-white">
            {needsJellyfin ? 'Where Is Jellyfin?' : 'Yotsuba Clover'}
          </h1>
          <p className="mt-1 text-xs text-zinc-400">{subtitle}</p>
        </div>

        {needsJellyfin ? (
          <JellyfinAddressForm
            address={address}
            error={error}
            submitting={submitting}
            onChangeAddress={login.setAddress}
            onSubmit={(e) => {
              e.preventDefault();
              void login.saveJellyfin();
            }}
          />
        ) : (
          <CredentialsForm
            username={username}
            password={password}
            error={error}
            submitting={submitting}
            onChangeUsername={setUsername}
            onChangePassword={setPassword}
            onSubmit={(e) => {
              e.preventDefault();
              void login.signIn(username, password);
            }}
          />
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
      </main>
    </div>
  );
}
