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

/** The panel is `w-52`. */
const MENU_WIDTH = 208;

interface ActionMenuProps {
  ariaLabel: string;
  actions: MenuAction[];
  size?: 'sm' | 'md';
}

export function ActionMenu({ ariaLabel, actions, size = 'sm' }: ActionMenuProps) {
  const [open, setOpen] = useState(false);
  const [opensRight, setOpensRight] = useState(false);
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
        onClick={(e) => {
          // Near the left edge of the screen there is only room on the other side
          setOpensRight(e.currentTarget.getBoundingClientRect().right < MENU_WIDTH + 12);
          setOpen((v) => !v);
        }}
        className={`glass-pill flex items-center justify-center rounded-xl text-zinc-300 transition-colors hover:text-white ${
          size === 'md' ? 'h-11 w-11' : 'h-9 w-9'
        }`}
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>
      <PopoverPanel
        open={open}
        className={`absolute top-full z-40 mt-1.5 w-52 rounded-xl border border-white/15 bg-[#111117] p-1.5 shadow-2xl ${
          opensRight ? 'left-0 origin-top-left' : 'right-0 origin-top-right'
        }`}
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
