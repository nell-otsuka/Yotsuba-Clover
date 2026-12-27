import { useMemo, useState } from 'react';
import { KeyRound, Loader2, Plus, Trash2 } from 'lucide-react';
import { SelectMenu } from '../../components/ui/SelectMenu';
import { UserAvatar } from '../../components/ui/UserAvatar';
import type { UserAccount, UserRole } from '../../types';
import {
  formatRoleLabel,
  formatUsername,
  ROLE_OPTIONS,
  ROLE_USES,
  sortUsersByRoleAndName,
} from '../../utils/roles';

interface UsersAdminSectionProps {
  currentUserId: string;
  isAdmin: boolean;
  accounts: UserAccount[];
  onAddUser: (
    username: string,
    password: string,
    displayName: string | undefined,
    role: UserRole
  ) => Promise<boolean>;
  onChangeRole: (account: UserAccount, role: UserRole) => void;
  onResetPassword: (userId: string, newPassword: string) => Promise<boolean>;
  onDeleteUser: (account: UserAccount) => void;
}

export function UsersAdminSection({
  currentUserId,
  isAdmin,
  accounts,
  onAddUser,
  onChangeRole,
  onResetPassword,
  onDeleteUser,
}: UsersAdminSectionProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('member');
  const [addingUser, setAddingUser] = useState(false);
  const [resetUserId, setResetUserId] = useState<string | null>(null);
  const [resetPw, setResetPw] = useState('');
  const [resetBusy, setResetBusy] = useState(false);

  const sortedAccounts = useMemo(() => sortUsersByRoleAndName(accounts), [accounts]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || password.length < 4 || addingUser) return;
    setAddingUser(true);
    try {
      const ok = await onAddUser(
        username.trim(),
        password,
        displayName.trim() || undefined,
        newRole
      );
      if (ok) {
        setUsername('');
        setPassword('');
        setDisplayName('');
        setNewRole('member');
      }
    } finally {
      setAddingUser(false);
    }
  };

  const handleResetSubmit = async (e: React.FormEvent, userId: string) => {
    e.preventDefault();
    if (resetPw.length < 4) return;
    setResetBusy(true);
    try {
      const ok = await onResetPassword(userId, resetPw);
      if (ok) {
        setResetUserId(null);
        setResetPw('');
      }
    } finally {
      setResetBusy(false);
    }
  };

  return (
    <section className="glass-panel flex flex-col gap-5 rounded-2xl p-5">
      {accounts.length === 0 && (
        <p className="text-xs text-red-300">Could not load the accounts</p>
      )}
      <div className="flex flex-col gap-2.5 empty:hidden">
        {sortedAccounts.map((acc) => {
          const isResetting = resetUserId === acc.id;
          return (
            <div
              key={acc.id}
              className="flex flex-col gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5"
            >
              <div className="flex items-center justify-between gap-3 max-sm:flex-wrap">
                <div className="flex min-w-0 items-center gap-3">
                  <UserAvatar name={acc.displayName} avatarUrl={acc.avatarUrl} size="md" />
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-white">{acc.displayName}</span>
                      {!(isAdmin && acc.id !== currentUserId) && (
                        <span className="rounded bg-white/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-zinc-200">
                          {formatRoleLabel(acc.role)}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-zinc-500">@{formatUsername(acc.username)}</div>
                  </div>
                </div>

                {isAdmin && acc.id !== currentUserId && (
                  <div className="flex items-center gap-1.5 max-sm:w-full">
                    <SelectMenu<UserRole>
                      fullWidth
                      ariaLabel={`Role for ${acc.displayName}`}
                      value={acc.role}
                      options={ROLE_OPTIONS}
                      onChange={(role) => {
                        if (role !== acc.role) onChangeRole(acc, role);
                      }}
                    />
                    {acc.role !== 'admin' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setResetUserId(isResetting ? null : acc.id);
                            setResetPw('');
                          }}
                          title="Reset Password"
                          aria-label={`Reset Password for ${acc.displayName}`}
                          className={`flex h-8 w-8 shrink-0 pointer-coarse:h-10 pointer-coarse:w-10 items-center justify-center rounded-xl border transition-colors ${
                            isResetting
                              ? 'border-white/25 bg-white/15 text-white'
                              : 'border-white/10 bg-white/[0.04] text-zinc-400 hover:border-white/25 hover:bg-white/10 hover:text-white'
                          }`}
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteUser(acc)}
                          title="Delete Account"
                          aria-label={`Delete ${acc.displayName}`}
                          className="flex h-8 w-8 shrink-0 pointer-coarse:h-10 pointer-coarse:w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-red-300 transition-colors hover:border-red-400/35 hover:bg-red-500/15 hover:text-red-200"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>

              {isAdmin && isResetting && (
                <form
                  onSubmit={(e) => void handleResetSubmit(e, acc.id)}
                  autoComplete="off"
                  className="flex flex-wrap items-center gap-2"
                >
                  <input
                    type="password"
                    name={`reset-pw-${acc.id}`}
                    autoComplete="new-password"
                    data-lpignore="true"
                    data-1p-ignore="true"
                    value={resetPw}
                    onChange={(e) => setResetPw(e.target.value)}
                    placeholder="New password, at least 4 characters"
                    className="h-10 w-full min-w-0 sm:flex-1 rounded-xl border border-white/10 bg-black/45 px-3 text-sm text-white placeholder:text-zinc-600 outline-none focus:border-white/25"
                  />
                  <button
                    type="submit"
                    disabled={resetBusy || resetPw.length < 4}
                    className="bg-accent text-accent-fg inline-flex h-10 items-center justify-center max-sm:flex-1 gap-1.5 rounded-xl px-4 text-xs font-semibold transition-colors disabled:opacity-50"
                  >
                    {resetBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Save Password
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setResetUserId(null);
                      setResetPw('');
                    }}
                    className="inline-flex h-10 items-center justify-center max-sm:flex-1 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white"
                  >
                    Cancel
                  </button>
                </form>
              )}
            </div>
          );
        })}
      </div>

      <dl className="flex flex-col gap-1.5 text-[11px] leading-snug">
        {ROLE_OPTIONS.map(({ value, label }) => (
          <div key={value} className="flex gap-3">
            <dt className="w-16 shrink-0 font-medium text-zinc-300">{label}</dt>
            <dd className="text-zinc-500">{ROLE_USES[value]}</dd>
          </div>
        ))}
      </dl>

      {isAdmin && (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          autoComplete="off"
          className="grid grid-cols-1 gap-2 border-t border-white/[0.07] pt-4 sm:grid-cols-2"
        >
          <h2 className="mb-1 font-display text-base font-bold text-white sm:col-span-2">
            Add Account
          </h2>
          <input
            type="text"
            name="new-watcher-username"
            autoComplete="off"
            data-lpignore="true"
            data-1p-ignore="true"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Username"
            className="h-10 rounded-xl border border-white/10 bg-black/45 px-3 text-sm text-white placeholder:text-zinc-600 outline-none focus:border-white/25"
          />
          <input
            type="password"
            name="new-watcher-password"
            autoComplete="new-password"
            data-lpignore="true"
            data-1p-ignore="true"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password, at least 4 characters"
            className="h-10 rounded-xl border border-white/10 bg-black/45 px-3 text-sm text-white placeholder:text-zinc-600 outline-none focus:border-white/25"
          />
          <input
            type="text"
            name="new-watcher-display-name"
            autoComplete="off"
            data-lpignore="true"
            data-1p-ignore="true"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Display name, optional"
            className="h-10 rounded-xl border border-white/10 bg-black/45 px-3 text-sm text-white placeholder:text-zinc-600 outline-none focus:border-white/25"
          />
          <SelectMenu<UserRole>
            isField
            isTall
            ariaLabel="Role"
            value={newRole}
            options={ROLE_OPTIONS}
            onChange={setNewRole}
          />
          <button
            type="submit"
            disabled={addingUser || !username.trim() || password.length < 4}
            className="bg-accent text-accent-fg inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap sm:col-span-2 rounded-xl px-4 text-xs font-semibold disabled:opacity-50"
          >
            {addingUser ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
            Add Account
          </button>
        </form>
      )}
    </section>
  );
}
