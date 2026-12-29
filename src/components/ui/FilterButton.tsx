import { ReactNode, useRef, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { useClickOutside } from '../../hooks/useClickOutside';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { useCramped } from '../../hooks/useMediaQuery';
import { OVERLAY_SURFACE_CLASS } from './overlayClasses';
import { PopoverPanel } from './PopoverPanel';
import { SheetPanel } from './SheetPanel';

interface FilterButtonProps {
  /** How many choices differ from what is normal, the sorting included. */
  count: number;
  onReset: () => void;
  /** Without its name on phones, where it stands beside tabs. */
  isIconOnPhones?: boolean;
  /** Of the panel on larger screens, in pixels. */
  panelWidth?: number;
  children: ReactNode;
}

/** The one button for every filter of a list: a popover on desktop, a sheet on phones. */
export function FilterButton({
  count,
  onReset,
  isIconOnPhones = false,
  panelWidth = 384,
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

  const reset =
    count > 0 ? (
      <button
        type="button"
        onClick={onReset}
        className="h-8 shrink-0 rounded-lg px-2.5 text-xs font-medium text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white"
      >
        Reset
      </button>
    ) : null;

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        aria-label={count > 0 ? `Filters, ${count} active` : 'Filters'}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`flex h-8 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-white/10 bg-surface-field px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:text-white pointer-coarse:h-10 ${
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
        <SheetPanel open={open} title="Filters" onClose={close} action={reset}>
          <div className="flex flex-col gap-3.5 px-4 py-3">{children}</div>
        </SheetPanel>
      ) : (
        <PopoverPanel
          open={open}
          floatFrom={rootRef}
          floatWidth={panelWidth}
          className={`overflow-y-auto overscroll-contain rounded-2xl border ${OVERLAY_SURFACE_CLASS}`}
        >
          <div role="dialog" aria-label="Filters" className="flex flex-col">
            {/* A set height, so it stays the same when Reset shows up */}
            <div className="flex h-11 items-center justify-between gap-2 border-b border-white/[0.08] px-4">
              <h2 className="font-display text-sm font-bold text-white">Filters</h2>
              {reset}
            </div>
            <div className="flex flex-col gap-3.5 p-4">{children}</div>
          </div>
        </PopoverPanel>
      )}
    </div>
  );
}

interface FilterFieldProps {
  label: string;
  children: ReactNode;
}

/** A labeled control row inside a filter dialog or popover. */
export function FilterField({ label, children }: FilterFieldProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-zinc-400">{label}</span>
      {children}
    </div>
  );
}

interface SegmentedFilterProps<T extends string> {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  columnsClass?: string;
}

function defaultColumnsClass(options: { label: string }[]): string {
  const hasLongLabel = options.some((opt) => opt.label.length > 10);
  if (options.length <= 2) return 'grid-cols-2';
  if (options.length === 3) return 'grid-cols-3';
  if (hasLongLabel) return 'grid-cols-2 sm:grid-cols-4';
  return 'grid-cols-4';
}

/** Compact multi-option segmented track matching TabStrip. */
export function SegmentedFilter<T extends string>({
  label,
  options,
  value,
  onChange,
  columnsClass,
}: SegmentedFilterProps<T>) {
  const cols = columnsClass ?? defaultColumnsClass(options);
  return (
    <FilterField label={label}>
      <div
        role="group"
        aria-label={label}
        className={`grid gap-1 rounded-xl border border-white/[0.08] bg-white/[0.025] p-1 ${cols}`}
      >
        {options.map((opt) => {
          const selected = opt.value === value;
          return (
            <button
              key={opt.value}
              type="button"
              aria-pressed={selected}
              onClick={() => onChange(opt.value)}
              className={`flex h-8 min-w-0 items-center justify-center truncate rounded-lg px-2 text-xs font-semibold transition-colors max-sm:h-9 pointer-coarse:h-9 ${
                selected ? 'bg-accent text-accent-fg' : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              <span className="truncate">{opt.label}</span>
            </button>
          );
        })}
      </div>
    </FilterField>
  );
}
