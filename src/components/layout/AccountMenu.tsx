import type { KeyboardEvent } from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, LogOut, UserCog } from 'lucide-react';
import { useClickOutside } from '../../hooks/useClickOutside';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import type { UserAccount } from '../../types';
import { formatUsername } from '../../utils/roles';
import { PopoverPanel } from '../ui/PopoverPanel';
import { UserAvatar } from '../ui/UserAvatar';

interface AccountMenuProps {
  currentUser: UserAccount;
  onOpenProfileSettings: () => void;
  onSignOut: () => void;
}

function resolveAccountKey(key: string, current: number | null): number | null {
  if (key === 'Home') return 0;
  if (key === 'End') return 1;
  if (key === 'ArrowDown') return current === null ? 0 : (current + 1) % 2;
  if (key === 'ArrowUp') return current === null ? 1 : (current + 1) % 2;
  return null;
}

export function AccountMenu({ currentUser, onOpenProfileSettings, onSignOut }: AccountMenuProps) {
  const [focusedItem, setFocusedItem] = useState<number | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<[HTMLButtonElement | null, HTMLButtonElement | null]>([null, null]);
  const menuId = useId();
  const open = focusedItem !== null;

  useClickOutside([menuRef], open, () => setFocusedItem(null));
  useEscapeKey(open, () => {
    setFocusedItem(null);
    triggerRef.current?.focus();
  });

  useEffect(() => {
    if (focusedItem !== null) itemRefs.current[focusedItem]?.focus();
  }, [focusedItem]);

  const onKey = (e: KeyboardEvent<HTMLElement>, current: number | null) => {
    if (current !== null && e.key === 'Tab') {
      setFocusedItem(null);
      return;
    }
    const next = resolveAccountKey(e.key, current);
    if (next === null) return;
    e.preventDefault();
    setFocusedItem(next);
  };

  return (
    <div ref={menuRef} className="relative flex shrink-0 justify-end lg:min-w-[120px]">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setFocusedItem((v) => (v === null ? 0 : null))}
        onKeyDown={(e) => onKey(e, null)}
        aria-label="Account menu"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        className="flex h-10 items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] pl-1.5 pr-2 transition-colors max-sm:h-11 max-sm:border-transparent max-sm:bg-transparent max-sm:px-2 hover:border-white/20 hover:bg-white/[0.07] sm:gap-2.5 sm:pr-2.5"
      >
        <UserAvatar name={currentUser.displayName} avatarUrl={currentUser.avatarUrl} size="sm" />
        <span className="hidden max-w-[100px] truncate text-xs font-medium text-zinc-100 md:inline">
          {currentUser.displayName}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 text-zinc-300 transition-transform duration-150 max-sm:hidden ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      <PopoverPanel
        open={open}
        className="absolute right-0 top-full z-50 mt-2 w-60 max-w-[calc(100vw-1.5rem)] origin-top-right rounded-2xl border border-white/15 bg-surface-elevated p-1.5 shadow-2xl"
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

        <div className="h-1" />

        <div id={menuId} role="menu" aria-label="Account menu" onKeyDown={(e) => onKey(e, focusedItem)}>
          <button
            ref={(el) => {
              itemRefs.current[0] = el;
            }}
            type="button"
            role="menuitem"
            tabIndex={focusedItem === 0 ? 0 : -1}
            onClick={() => {
              onOpenProfileSettings();
              setFocusedItem(null);
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-zinc-200 outline-none transition-colors hover:bg-white/10 focus-visible:bg-white/10 pointer-coarse:py-3 pointer-coarse:text-sm"
          >
            <UserCog className="h-3.5 w-3.5 text-zinc-400" />
            Profile &amp; Appearance
          </button>

          <button
            ref={(el) => {
              itemRefs.current[1] = el;
            }}
            type="button"
            role="menuitem"
            tabIndex={focusedItem === 1 ? 0 : -1}
            onClick={() => {
              onSignOut();
              setFocusedItem(null);
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-red-300 outline-none transition-colors hover:bg-red-500/15 focus-visible:bg-red-500/15 pointer-coarse:py-3 pointer-coarse:text-sm"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </PopoverPanel>
    </div>
  );
}
