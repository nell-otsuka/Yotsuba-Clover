import { useRef, useState } from 'react';
import { Check, ChevronDown, LogOut, Shield, UserCog } from 'lucide-react';
import { useClickOutside } from '../../hooks/useClickOutside';
import { UserAccount } from '../../types';
import { UserAvatar } from '../ui/UserAvatar';

interface AccountMenuProps {
  currentUser: UserAccount;
  accounts: UserAccount[];
  onOpenProfileSettings: () => void;
  onSwitchAccount: (userId: string) => void;
  onSignOut: () => void;
}

export function AccountMenu({
  currentUser,
  accounts,
  onOpenProfileSettings,
  onSwitchAccount,
  onSignOut,
}: AccountMenuProps) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useClickOutside([menuRef], open, () => setOpen(false));

  return (
    <div ref={menuRef} className="relative flex min-w-[120px] justify-end">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-label="Account menu"
        className="flex h-10 items-center gap-2.5 rounded-xl border border-white/[0.08] bg-white/[0.03] pl-1.5 pr-2.5 transition-all hover:border-white/20 hover:bg-white/[0.07]"
      >
        <UserAvatar name={currentUser.displayName} avatarUrl={currentUser.avatarUrl} size="sm" />
        <span className="hidden sm:inline max-w-[100px] truncate text-xs font-medium text-zinc-100">
          {currentUser.displayName}
        </span>
        <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />
      </button>

      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-64 rounded-2xl border border-white/15 bg-[#111117] p-2 shadow-2xl">
          <div className="flex items-center gap-3 rounded-xl px-2.5 py-2">
            <UserAvatar name={currentUser.displayName} avatarUrl={currentUser.avatarUrl} size="md" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-sm font-semibold text-white">
                  {currentUser.displayName}
                </span>
                {currentUser.role === 'admin' && (
                  <span className="inline-flex items-center gap-0.5 rounded bg-white/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-zinc-200">
                    <Shield className="h-2.5 w-2.5" />
                    Admin
                  </span>
                )}
              </div>
              <div className="truncate text-[11px] text-zinc-500">
                Jellyfin · @{currentUser.username}
              </div>
            </div>
          </div>

          <div className="my-1.5 h-px bg-white/[0.08]" />

          <button
            onClick={() => {
              onOpenProfileSettings();
              setOpen(false);
            }}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/10"
          >
            <UserCog className="h-3.5 w-3.5 text-zinc-400" />
            Profile &amp; Appearance
          </button>

          <div className="my-1.5 h-px bg-white/[0.08]" />
          <div className="px-3 pb-1 pt-0.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Switch Account
          </div>
          <div className="flex flex-col gap-0.5">
            {accounts.map((acc) => {
              const isCurrent = acc.id === currentUser.id;
              return (
                <button
                  key={acc.id}
                  onClick={() => {
                    onSwitchAccount(acc.id);
                    setOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-1.5 text-left text-xs text-zinc-200 hover:bg-white/10"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <UserAvatar
                      name={acc.displayName}
                      avatarUrl={acc.avatarUrl}
                      size="xs"
                      useAccent={false}
                    />
                    <div className="min-w-0">
                      <div className="truncate font-medium text-zinc-100">{acc.displayName}</div>
                      <div className="text-[10px] capitalize text-zinc-500">{acc.role}</div>
                    </div>
                  </div>
                  {isCurrent && <Check className="text-accent h-3.5 w-3.5 shrink-0" />}
                </button>
              );
            })}
          </div>

          <div className="my-1.5 h-px bg-white/[0.08]" />

          <button
            onClick={() => {
              onSignOut();
              setOpen(false);
            }}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs text-red-300 hover:bg-red-500/15"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      )}
    </div>
  );
}
