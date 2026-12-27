import { ReactNode, useRef, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { useClickOutside } from '../../hooks/useClickOutside';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { useCramped } from '../../hooks/useMediaQuery';
import { ChipList } from './ChipList';
import { PopoverPanel } from './PopoverPanel';
import { SheetPanel } from './SheetPanel';

interface FilterButtonProps {
  /** How many choices differ from what is normal, the sorting included. */
  count: number;
  onReset: () => void;
  /** Without its name on phones, where it stands beside tabs. */
  isIconOnPhones?: boolean;
  /** The sheet opens in its largest size, for choices that come later. */
  isTall?: boolean;
  /** Of the panel on larger screens, in pixels. */
  panelWidth?: number;
  /** One `FilterGroup` for each filter. */
  children: ReactNode;
}

/** The one button for every filter of a list: a sheet on phones, a panel under it on larger screens. */
export function FilterButton({
  count,
  onReset,
  isIconOnPhones = false,
  isTall = false,
  panelWidth = 448,
  children,
}: FilterButtonProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const isSheet = useCramped();
  const close = () => setOpen(false);

  useClickOutside([rootRef], open && !isSheet, close);
  useEscapeKey(open && !isSheet, () => {
    close();
    triggerRef.current?.focus();
  });

  const reset = (
    <button
      type="button"
      onClick={onReset}
      disabled={count === 0}
      className={`h-7 rounded-lg px-2 text-xs font-semibold text-zinc-200 transition-colors hover:bg-white/10 hover:text-white max-sm:h-11 max-sm:px-3 pointer-coarse:h-11 pointer-coarse:px-3 ${
        count > 0 ? '' : 'invisible'
      }`}
    >
      Reset
    </button>
  );

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        aria-label={count > 0 ? `Filters, ${count} active` : 'Filters'}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`flex h-8 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-white/10 bg-[#0e0e13] px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:text-white pointer-coarse:h-10 ${
          isIconOnPhones ? 'max-sm:w-10 max-sm:px-0' : ''
        }`}
      >
        <SlidersHorizontal className="h-3.5 w-3.5 text-zinc-400" />
        <span className={isIconOnPhones ? 'max-sm:hidden' : ''}>Filters</span>
      </button>
      {/* On the corner, so the button keeps its size */}
      {count > 0 && (
        <span className="bg-accent text-accent-fg pointer-events-none absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold tabular-nums">
          {count}
        </span>
      )}

      {isSheet ? (
        <SheetPanel open={open} title="Filters" tall={isTall} onClose={close} action={reset}>
          <SheetGroups>{children}</SheetGroups>
        </SheetPanel>
      ) : (
        <PopoverPanel
          open={open}
          floatFrom={rootRef}
          floatWidth={panelWidth}
          className="overflow-y-auto overscroll-contain rounded-xl border border-white/15 bg-[#111117] p-4 text-white shadow-2xl"
        >
          <div role="dialog" aria-label="Filters" className="relative flex flex-col gap-3">
            {children}
            <div className="absolute -right-1 top-0 flex h-7 items-center">{reset}</div>
          </div>
        </PopoverPanel>
      )}
    </div>
  );
}

/** Keeps the keyboard in the sheet, also when a dialog is open behind it. */
function SheetGroups({ children }: { children: ReactNode }) {
  const sheetRef = useRef<HTMLElement | null>(null);
  useDialogFocus(sheetRef, true);
  return (
    <div
      ref={(el) => {
        sheetRef.current = el?.closest<HTMLElement>('[role="dialog"]') ?? null;
      }}
      className="flex flex-col gap-3 px-3 landscape:pr-2 pb-4 pt-1"
    >
      {children}
    </div>
  );
}

interface FilterGroupProps<T extends string> {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  /** At the end of the heading. The first group leaves this place to Reset. */
  action?: ReactNode;
  /** How the choices are laid out. Side by side without it. */
  className?: string;
}

export function FilterGroup<T extends string>({
  label,
  options,
  value,
  onChange,
  action,
  className = 'flex flex-wrap cramped:[&>button]:px-2.5 cramped:landscape:[&>button]:px-2',
}: FilterGroupProps<T>) {
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-1.5">
      <div className="flex min-h-7 items-center justify-between gap-2">
        <h3 className="whitespace-nowrap text-xs font-semibold text-zinc-400">{label}</h3>
        {action}
      </div>
      <ChipList
        options={options}
        chosen={[value]}
        onPress={onChange}
        className={className}
      />
    </div>
  );
}
