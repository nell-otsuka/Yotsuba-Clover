import { ReactNode, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { useClickOutside } from '../../hooks/useClickOutside';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { PopoverPanel } from './PopoverPanel';

export interface SelectOption<T extends string> {
  value: T;
  label: string;
}

interface SelectMenuProps<T extends string> {
  ariaLabel: string;
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  align?: 'left' | 'right';
  triggerSuffix?: ReactNode;
  footer?: ReactNode;
}

export function SelectMenu<T extends string>({
  ariaLabel,
  value,
  options,
  onChange,
  align = 'right',
  triggerSuffix,
  footer,
}: SelectMenuProps<T>) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useClickOutside([rootRef], open, () => setOpen(false));

  useEscapeKey(open, () => setOpen(false));

  const active = options.find((o) => o.value === value);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex h-8 items-center gap-2 whitespace-nowrap rounded-xl border border-white/10 bg-[#0e0e13] px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:text-white"
      >
        <span>{active?.label ?? value}</span>
        {triggerSuffix}
        <ChevronDown
          className={`h-3.5 w-3.5 text-zinc-500 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      <PopoverPanel
        open={open}
        className={`absolute top-full z-40 mt-1.5 max-h-72 min-w-[168px] overflow-y-auto rounded-xl border border-white/15 bg-[#111117] p-1.5 shadow-2xl ${
          align === 'right' ? 'right-0 origin-top-right' : 'left-0 origin-top-left'
        }`}
      >
        {options.map((opt) => {
          const selected = opt.value === value;
          return (
            <button
              key={opt.value}
              type="button"
              role="option"
              aria-selected={selected}
              onClick={() => {
                onChange(opt.value);
                setOpen(false);
              }}
              className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                selected
                  ? 'bg-accent text-accent-fg'
                  : 'text-zinc-200 hover:bg-white/10'
              }`}
            >
              <span className="truncate">{opt.label}</span>
              {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
            </button>
          );
        })}
        {footer && <div className="mt-1.5 border-t border-white/10 pt-1.5">{footer}</div>}
      </PopoverPanel>
    </div>
  );
}
