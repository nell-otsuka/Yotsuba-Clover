import type { FormEvent } from 'react';
import { KeyRound, Loader2, Plus, Trash2 } from 'lucide-react';
import { SelectMenu } from '../../components/ui/SelectMenu';
import { UserAvatar } from '../../components/ui/UserAvatar';
import { useUsersAdminState } from '../../hooks/useUsersAdminState';
import type { UserAccount, UserRole } from '../../types';
import { formatRoleLabel, formatUsername, ROLE_OPTIONS, ROLE_USES } from '../../utils/roles';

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

interface ResetControls {
  userId: string | null;
  password: string;
  busy: boolean;
  onToggle: (userId: string) => void;
  onChange: (value: string) => void;
  onSubmit: (e: FormEvent, userId: string) => void;
  onCancel: () => void;
}

interface UserAccountCardProps {
  account: UserAccount;
  currentUserId: string;
  isAdmin: boolean;
  reset: ResetControls;
  onChangeRole: (account: UserAccount, role: UserRole) => void;
  onDeleteUser: (account: UserAccount) => void;
}

const FIELD_CLASS =
  'h-10 rounded-xl border border-white/10 bg-black/45 px-3 text-sm text-white placeholder:text-zinc-600 outline-none focus:border-white/25';

function UserAccountCard({
  account,
  currentUserId,
  isAdmin,
  reset,
  onChangeRole,
  onDeleteUser,
}: UserAccountCardProps) {
  const canManage = isAdmin && account.id !== currentUserId;
  const isResetting = reset.userId === account.id;
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
      <div className="flex items-center justify-between gap-3 max-sm:flex-wrap">
        <div className="flex min-w-0 items-center gap-3">
          <UserAvatar name={account.displayName} avatarUrl={account.avatarUrl} size="md" />
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-white">{account.displayName}</span>
              {!canManage && (
                <span className="rounded bg-white/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-zinc-200">
                  {formatRoleLabel(account.role)}
                </span>
              )}
            </div>
            <div className="text-[11px] text-zinc-500">@{formatUsername(account.username)}</div>
          </div>
        </div>

        {canManage && (
          <div className="flex items-center gap-1.5 max-sm:w-full">
            <SelectMenu<UserRole>
              fullWidth
              ariaLabel={`Role for ${account.displayName}`}
              value={account.role}
              options={ROLE_OPTIONS}
              onChange={(role) => {
                if (role !== account.role) onChangeRole(account, role);
              }}
            />
            {account.role !== 'admin' && (
              <>
                <button
                  type="button"
                  onClick={() => reset.onToggle(account.id)}
                  title="Reset Password"
                  aria-label={`Reset Password for ${account.displayName}`}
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
                  onClick={() => onDeleteUser(account)}
                  title="Delete Account"
                  aria-label={`Delete ${account.displayName}`}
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
          onSubmit={(e) => reset.onSubmit(e, account.id)}
          autoComplete="off"
          className="flex flex-wrap items-center gap-2"
        >
          <input
            type="password"
            name={`reset-pw-${account.id}`}
            aria-label={`New password for ${account.displayName}`}
            autoComplete="new-password"
            data-lpignore="true"
            data-1p-ignore="true"
            value={reset.password}
            onChange={(e) => reset.onChange(e.target.value)}
            placeholder="New password, at least 4 characters"
            className={`w-full min-w-0 sm:flex-1 ${FIELD_CLASS}`}
          />
          <button
            type="submit"
            disabled={reset.busy || reset.password.length < 4}
            className="bg-accent text-accent-fg inline-flex h-10 items-center justify-center max-sm:flex-1 gap-1.5 rounded-xl px-4 text-xs font-semibold transition-colors disabled:opacity-50"
          >
            {reset.busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Save Password
          </button>
          <button
            type="button"
            onClick={reset.onCancel}
            className="inline-flex h-10 items-center justify-center max-sm:flex-1 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white"
          >
            Cancel
          </button>
        </form>
      )}
    </div>
  );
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
  const state = useUsersAdminState({ accounts, onAddUser, onResetPassword });
  const resetControls: ResetControls = {
    userId: state.resetUserId,
    password: state.resetPw,
    busy: state.resetBusy,
    onToggle: state.toggleReset,
    onChange: state.setResetPw,
    onSubmit: (e, userId) => void state.handleResetSubmit(e, userId),
    onCancel: state.cancelReset,
  };

  return (
    <section className="glass-panel flex flex-col gap-5 rounded-2xl p-5">
      {accounts.length === 0 && (
        <p role="alert" className="text-xs text-red-300">
          Could not load the accounts
        </p>
      )}
      <div className="flex flex-col gap-2.5 empty:hidden">
        {state.sortedAccounts.map((acc) => (
          <UserAccountCard
            key={acc.id}
            account={acc}
            currentUserId={currentUserId}
            isAdmin={isAdmin}
            reset={resetControls}
            onChangeRole={onChangeRole}
            onDeleteUser={onDeleteUser}
          />
        ))}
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
          onSubmit={(e) => void state.handleSubmit(e)}
          autoComplete="off"
          className="grid grid-cols-1 gap-2 border-t border-white/[0.07] pt-4 sm:grid-cols-2"
        >
          <h2 className="mb-1 font-display text-base font-bold text-white sm:col-span-2">
            Add Account
          </h2>
          <input
            type="text"
            name="new-watcher-username"
            aria-label="Username"
            autoComplete="off"
            data-lpignore="true"
            data-1p-ignore="true"
            value={state.username}
            onChange={(e) => state.setUsername(e.target.value)}
            placeholder="Username"
            className={FIELD_CLASS}
          />
          <input
            type="password"
            name="new-watcher-password"
            aria-label="Password"
            autoComplete="new-password"
            data-lpignore="true"
            data-1p-ignore="true"
            value={state.password}
            onChange={(e) => state.setPassword(e.target.value)}
            placeholder="Password, at least 4 characters"
            className={FIELD_CLASS}
          />
          <input
            type="text"
            name="new-watcher-display-name"
            aria-label="Display name"
            autoComplete="off"
            data-lpignore="true"
            data-1p-ignore="true"
            value={state.displayName}
            onChange={(e) => state.setDisplayName(e.target.value)}
            placeholder="Display name, optional"
            className={FIELD_CLASS}
          />
          <SelectMenu<UserRole>
            isField
            isTall
            ariaLabel="Role"
            value={state.newRole}
            options={ROLE_OPTIONS}
            onChange={state.setNewRole}
          />
          <button
            type="submit"
            disabled={state.addingUser || !state.username.trim() || state.password.length < 4}
            className="bg-accent text-accent-fg inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap sm:col-span-2 rounded-xl px-4 text-xs font-semibold disabled:opacity-50"
          >
            {state.addingUser ? (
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
