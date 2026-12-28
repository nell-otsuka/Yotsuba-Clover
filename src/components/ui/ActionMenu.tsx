import type { KeyboardEvent } from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import { LucideIcon, MoreHorizontal } from 'lucide-react';
import { useClickOutside } from '../../hooks/useClickOutside';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { PopoverPanel } from './PopoverPanel';

export interface MenuAction {
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
  isDangerous?: boolean;
}

const MENU_WIDTH = 296;

interface ActionMenuProps {
  ariaLabel: string;
  actions: MenuAction[];
  /** `card` is a bare icon at the end of a line on a card, which shows up with the pointer. */
  size?: 'sm' | 'md' | 'card';
  /** Opens once the actions are known, so it never grows under the pointer. */
  isLoading?: boolean;
}

const TRIGGER_CLASS = {
  sm: 'glass-pill h-9 w-9 rounded-xl text-zinc-300',
  md: 'glass-pill h-11 w-11 rounded-xl text-zinc-300',
  card: 'h-7 w-7 rounded-lg text-zinc-300 pointer-coarse:h-10 pointer-coarse:w-10 focus-visible:opacity-100 aria-expanded:opacity-100 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100',
};

function resolveTriggerOpenIndex(key: string, count: number): number | null {
  if (key === 'ArrowDown' || key === 'Home') return 0;
  if (key === 'ArrowUp' || key === 'End') return count - 1;
  return null;
}

function resolveMenuNavIndex(key: string, current: number, count: number): number | null {
  if (key === 'ArrowDown') return (current + 1) % count;
  if (key === 'ArrowUp') return (current - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}

export function ActionMenu({ ariaLabel, actions, size = 'sm', isLoading = false }: ActionMenuProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const menuId = useId();
  const open = activeIndex !== null;
  const safeIndex =
    activeIndex !== null && actions.length > 0 ? Math.min(activeIndex, actions.length - 1) : -1;

  const closeMenu = (restoreFocus = false) => {
    setActiveIndex(null);
    if (restoreFocus) triggerRef.current?.focus();
  };

  useClickOutside([rootRef], open, () => closeMenu(false));
  useEscapeKey(open, () => closeMenu(true));

  useEffect(() => {
    if (open && !isLoading && safeIndex >= 0) {
      itemRefs.current[safeIndex]?.focus();
    }
  }, [open, isLoading, safeIndex]);

  if (actions.length === 0) return null;

  const handleTriggerKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const target = resolveTriggerOpenIndex(e.key, actions.length);
    if (target === null) return;
    e.preventDefault();
    setActiveIndex(target);
  };

  const handleMenuKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Tab') {
      closeMenu(false);
      return;
    }
    const next = resolveMenuNavIndex(e.key, Math.max(0, safeIndex), actions.length);
    if (next === null) return;
    e.preventDefault();
    setActiveIndex(next);
  };

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open && !isLoading ? menuId : undefined}
        onClick={() => (open ? closeMenu(false) : setActiveIndex(0))}
        onKeyDown={handleTriggerKeyDown}
        className={`flex items-center justify-center transition-colors hover:text-white ${TRIGGER_CLASS[size]}`}
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>
      <PopoverPanel
        open={open && !isLoading}
        floatFrom={rootRef}
        floatWidth={MENU_WIDTH}
        className="absolute right-0 top-full z-40 mt-1.5 w-74 overflow-y-auto rounded-xl border border-white/15 bg-surface-elevated p-1.5 shadow-2xl"
      >
        <div id={menuId} role="menu" aria-label={ariaLabel} onKeyDown={handleMenuKeyDown}>
          {actions.map(({ label, icon: Icon, onSelect, isDangerous }, index) => (
            <button
              key={label}
              ref={(el) => {
                itemRefs.current[index] = el;
              }}
              type="button"
              role="menuitem"
              tabIndex={index === safeIndex ? 0 : -1}
              onClick={() => {
                closeMenu(false);
                onSelect();
              }}
              className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs outline-none transition-colors pointer-coarse:py-3 pointer-coarse:text-sm ${
                isDangerous
                  ? 'text-red-300 hover:bg-red-500/15 focus-visible:bg-red-500/15'
                  : 'text-zinc-200 hover:bg-white/10 focus-visible:bg-white/10'
              }`}
            >
              <Icon className={`h-3.5 w-3.5 ${isDangerous ? '' : 'text-zinc-400'}`} />
              {label}
            </button>
          ))}
        </div>
      </PopoverPanel>
    </div>
  );
}
