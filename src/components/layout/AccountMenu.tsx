import { useRef, useState } from 'react';
import { ChevronDown, LogOut, UserCog } from 'lucide-react';
import { useClickOutside } from '../../hooks/useClickOutside';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { UserAccount } from '../../types';
import { formatUsername } from '../../utils/roles';
import { PopoverPanel } from '../ui/PopoverPanel';
import { UserAvatar } from '../ui/UserAvatar';

interface AccountMenuProps {
  currentUser: UserAccount;
  onOpenProfileSettings: () => void;
  onSignOut: () => void;
}

export function AccountMenu({
  currentUser,
  onOpenProfileSettings,
  onSignOut,
}: AccountMenuProps) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useClickOutside([menuRef], open, () => setOpen(false));
  useEscapeKey(open, () => setOpen(false));

  return (
    <div ref={menuRef} className="relative flex shrink-0 justify-end lg:min-w-[120px]">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-label="Account menu"
        className="flex h-10 items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] pl-1.5 pr-2 transition-colors max-sm:h-11 max-sm:border-transparent max-sm:bg-transparent max-sm:px-2 hover:border-white/20 hover:bg-white/[0.07] sm:gap-2.5 sm:pr-2.5"
      >
        <UserAvatar name={currentUser.displayName} avatarUrl={currentUser.avatarUrl} size="sm" />
        <span className="hidden max-w-[100px] truncate text-xs font-medium text-zinc-100 md:inline">
          {currentUser.displayName}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 text-zinc-500 transition-transform duration-150 max-sm:hidden ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      <PopoverPanel
        open={open}
        className="absolute right-0 top-full z-50 mt-2 w-60 max-w-[calc(100vw-1.5rem)] origin-top-right rounded-2xl border border-white/15 bg-[#111117] p-2 shadow-2xl"
      >
          <div className="flex items-center gap-3 rounded-xl px-2.5 py-2">
            <UserAvatar name={currentUser.displayName} avatarUrl={currentUser.avatarUrl} size="md" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-white">
                {currentUser.displayName}
              </div>
              <div className="truncate text-[11px] text-zinc-500">
                @{formatUsername(currentUser.username)}
              </div>
            </div>
          </div>

          <div className="my-1.5 h-px bg-white/[0.08]" />

          <button
            onClick={() => {
              onOpenProfileSettings();
              setOpen(false);
            }}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs pointer-coarse:py-3 pointer-coarse:text-sm text-zinc-200 hover:bg-white/10"
          >
            <UserCog className="h-3.5 w-3.5 text-zinc-400" />
            Profile &amp; Appearance
          </button>

          <button
            onClick={() => {
              onSignOut();
              setOpen(false);
            }}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs pointer-coarse:py-3 pointer-coarse:text-sm text-red-300 hover:bg-red-500/15"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
      </PopoverPanel>
    </div>
  );
}
