import { ReactNode, useRef, useState } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import { useClickOutside } from '../../hooks/useClickOutside';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { useCramped } from '../../hooks/useMediaQuery';
import { usePresence } from '../../hooks/usePresence';
import { ModalShell } from '../modals/ModalShell';
import { CLOSE_BUTTON_CLASS } from './buttonClasses';
import { OVERLAY_HEADER_CLASS, OVERLAY_SURFACE_CLASS } from './overlayClasses';
import { PopoverPanel } from './PopoverPanel';
import { SheetPanel } from './SheetPanel';

interface FilterButtonProps {
  /** How many choices differ from what is normal, the sorting included. */
  count: number;
  onReset: () => void;
  /** `modal` uses a sheet/centered dialog; `popover` keeps small filter sets inline. */
  mode?: 'modal' | 'popover';
  /** Without its name on phones, where it stands beside tabs. */
  isIconOnPhones?: boolean;
  /** Of the panel on larger screens in popover mode, in pixels. */
  panelWidth?: number;
  children: ReactNode;
}

/** The one button for every filter of a list: a modal dialog by default, or an inline popover. */
export function FilterButton({
  count,
  onReset,
  mode = 'modal',
  isIconOnPhones = false,
  panelWidth = 312,
  children,
}: FilterButtonProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const isCramped = useCramped();
  const isSheet = mode === 'popover' && isCramped;
  const isPopover = mode === 'popover' && !isSheet;
  const { mounted, closing } = usePresence(mode === 'modal' && open, 180);
  const close = () => setOpen(false);

  useClickOutside([rootRef], open && isPopover, close);
  useEscapeKey(open && isPopover, () => {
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

      {mode === 'modal' ? (
        <ModalShell
          mounted={mounted}
          closing={closing}
          onClose={close}
          variant="sheet"
          ariaLabel="Filters"
          panelClassName="flex max-h-[85dvh] w-full flex-col sm:max-w-md"
        >
          <div className={`${OVERLAY_HEADER_CLASS} pt-3 pb-3 pr-3.5`}>
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <h2 className="truncate font-display text-base font-bold text-white">Filters</h2>
              {count > 0 && (
                <span className="bg-accent/15 text-accent inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-2 text-[11px] font-semibold tabular-nums">
                  {count}
                </span>
              )}
            </div>
            {reset}
            <button type="button" onClick={close} aria-label="Close" className={CLOSE_BUTTON_CLASS}>
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-5 py-5">
            {children}
          </div>
        </ModalShell>
      ) : isSheet ? (
        <SheetPanel open={open} title="Filters" onClose={close} action={reset}>
          <div className="flex flex-col gap-4 px-5 py-4">{children}</div>
        </SheetPanel>
      ) : (
        <PopoverPanel
          open={open}
          floatFrom={rootRef}
          floatWidth={panelWidth}
          className={`overflow-y-auto overscroll-contain rounded-2xl border ${OVERLAY_SURFACE_CLASS}`}
        >
          <div role="dialog" aria-label="Filters" className="flex flex-col">
            <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] px-4 py-3">
              <h2 className="font-display text-sm font-bold text-white">Filters</h2>
              {reset}
            </div>
            <div className="flex flex-col gap-4 p-4">{children}</div>
          </div>
        </PopoverPanel>
      )}
    </div>
  );
}

interface FilterSectionProps {
  title: string;
  divided?: boolean;
  children: ReactNode;
}

/** A titled group of controls inside the filters dialog. */
export function FilterSection({ title, divided = false, children }: FilterSectionProps) {
  return (
    <section
      aria-label={title}
      className={`flex flex-col gap-3 ${divided ? 'border-t border-white/[0.07] pt-4' : ''}`}
    >
      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">{title}</h3>
      {children}
    </section>
  );
}

interface FilterFieldProps {
  label: string;
  children: ReactNode;
}

/** A labeled control row inside a filter section or popover. */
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
  /** Shows calm neutral styling instead of accent when this default choice is selected. */
  defaultValue?: T;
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

/** Compact multi-option segmented track for small mutually-exclusive filter sets. */
export function SegmentedFilter<T extends string>({
  label,
  options,
  value,
  defaultValue,
  onChange,
  columnsClass,
}: SegmentedFilterProps<T>) {
  const cols = columnsClass ?? defaultColumnsClass(options);
  return (
    <FilterField label={label}>
      <div
        role="group"
        aria-label={label}
        className={`grid gap-1 rounded-xl border border-white/[0.08] bg-black/45 p-1 ${cols}`}
      >
        {options.map((opt) => {
          const selected = opt.value === value;
          const isNeutralSelected =
            selected && defaultValue !== undefined && opt.value === defaultValue;
          return (
            <button
              key={opt.value}
              type="button"
              aria-pressed={selected}
              onClick={() => onChange(opt.value)}
              className={`flex h-8 min-w-0 items-center justify-center truncate rounded-lg px-2 text-xs font-medium transition-colors max-sm:h-9 pointer-coarse:h-9 ${
                isNeutralSelected
                  ? 'bg-white/[0.12] text-white shadow-sm'
                  : selected
                    ? 'bg-accent text-accent-fg shadow-sm'
                    : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100'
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
