import { useRef, useState } from 'react';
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

export function ActionMenu({ ariaLabel, actions, size = 'sm', isLoading = false }: ActionMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useClickOutside([rootRef], open, () => setOpen(false));

  useEscapeKey(open, () => setOpen(false));

  if (actions.length === 0) return null;

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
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
        <div role="menu">
          {actions.map(({ label, icon: Icon, onSelect, isDangerous }) => (
            <button
              key={label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onSelect();
              }}
              className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs transition-colors pointer-coarse:py-3 pointer-coarse:text-sm ${
                isDangerous ? 'text-red-300 hover:bg-red-500/15' : 'text-zinc-200 hover:bg-white/10'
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
