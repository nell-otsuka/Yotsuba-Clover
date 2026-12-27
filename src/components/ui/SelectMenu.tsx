import { KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';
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
  /** What the button says when the value is not among the options shown. */
  valueLabel?: string;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  align?: 'left' | 'right';
  fullWidth?: boolean;
  /**
   * One field of a form in a dialog: as wide as its box, as large as the fields beside it, and its
   * list is not cut off by the dialog.
   */
  isField?: boolean;
  /** As high as the text fields of a form. */
  isTall?: boolean;
  /** Shows a live search input when more than 10 options are present. */
  searchable?: boolean;
  /** Highlights a field trigger when its value differs from the default. */
  isActive?: boolean;
}

export function SelectMenu<T extends string>({
  ariaLabel,
  value,
  valueLabel,
  options,
  onChange,
  align = 'right',
  fullWidth = false,
  isField = false,
  isTall = false,
  searchable = false,
  isActive = false,
}: SelectMenuProps<T>) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(() =>
    Math.max(
      0,
      options.findIndex((o) => o.value === value)
    )
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const wasOpenRef = useRef(false);
  const listboxId = useId();
  const [search, setSearch] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  const showSearch = searchable && options.length > 10;
  const needle = showSearch ? search.trim().toLowerCase() : '';
  const visibleOptions = needle
    ? options.filter((o) => o.label.toLowerCase().includes(needle))
    : options;

  const closeMenu = (restoreFocus = false) => {
    setOpen(false);
    setSearch('');
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  };

  const openMenu = (initialIndex?: number) => {
    setSearch('');
    if (options.length === 0) {
      setActiveIndex(-1);
      setOpen(true);
      return;
    }
    const selectedIdx = options.findIndex((o) => o.value === value);
    const fallback = selectedIdx >= 0 ? selectedIdx : 0;
    const target =
      initialIndex !== undefined
        ? Math.max(0, Math.min(options.length - 1, initialIndex))
        : fallback;
    setActiveIndex(target);
    setOpen(true);
  };

  useClickOutside([rootRef], open, () => closeMenu(false));
  useEscapeKey(open, () => closeMenu(true));

  const safeActiveIndex =
    visibleOptions.length > 0 ? Math.max(0, Math.min(activeIndex, visibleOptions.length - 1)) : -1;

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      if (showSearch) {
        searchInputRef.current?.focus();
      } else if (safeActiveIndex >= 0) {
        optionRefs.current[safeActiveIndex]?.focus();
      }
    }
    wasOpenRef.current = open;
  }, [open, safeActiveIndex, showSearch]);

  const active = options.find((o) => o.value === value);

  const moveTo = (index: number) => {
    if (visibleOptions.length === 0) return;
    const next = ((index % visibleOptions.length) + visibleOptions.length) % visibleOptions.length;
    setActiveIndex(next);
    optionRefs.current[next]?.focus();
  };

  const handleTriggerKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      openMenu();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      openMenu(options.length - 1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      openMenu(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      openMenu(options.length - 1);
    }
  };

  const handleSearchKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveTo(0);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveTo(visibleOptions.length - 1);
    } else if (e.key === 'Enter') {
      const targetOpt = visibleOptions[safeActiveIndex];
      if (!targetOpt) return;
      e.preventDefault();
      onChange(targetOpt.value);
      closeMenu(true);
    }
  };

  const handleListboxKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (visibleOptions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveTo(safeActiveIndex + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveTo(safeActiveIndex - 1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      moveTo(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      moveTo(visibleOptions.length - 1);
    } else if (e.key === 'Enter') {
      const targetOpt = visibleOptions[safeActiveIndex];
      if (!targetOpt) return;
      e.preventDefault();
      onChange(targetOpt.value);
      closeMenu(true);
    }
  };

  const triggerTone = isField
    ? isActive
      ? 'border-[var(--accent)]/45 text-white hover:border-[var(--accent)]/60'
      : 'border-white/10 text-zinc-300 hover:border-white/20 hover:text-white'
    : 'border-white/10 text-zinc-200 hover:border-white/20 hover:text-white';

  return (
    <div ref={rootRef} className={`relative ${isField ? 'w-full' : fullWidth ? 'w-full min-w-0 sm:w-auto' : ''}`}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        onClick={() => (open ? closeMenu(false) : openMenu())}
        onKeyDown={handleTriggerKeyDown}
        className={`flex ${isTall ? 'h-10' : 'h-8'} max-w-full items-center gap-2 whitespace-nowrap pointer-coarse:h-10 rounded-xl border bg-[#0e0e13] px-3 ${isTall ? '' : 'text-xs'} font-medium transition-colors ${triggerTone} ${
          isField
            ? `w-full justify-between ${isTall ? 'text-sm' : 'pointer-coarse:text-base'}`
            : fullWidth
              ? 'w-full justify-between sm:w-auto'
              : ''
        }`}
      >
        <span className="grid min-w-0 text-left">
          <span className="truncate">{valueLabel ?? active?.label ?? value}</span>
          {/* The widest option sets the width, so the button and its list are always the same size */}
          {options.map((opt) => (
            <span key={opt.value} aria-hidden="true" className="invisible h-0 overflow-hidden pr-5">
              {opt.label}
            </span>
          ))}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-zinc-500 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      <PopoverPanel
        open={open}
        floatFrom={isField ? rootRef : undefined}
        className={`absolute inset-x-0 top-full z-40 mt-1.5 max-h-72 overflow-y-auto rounded-xl border border-white/15 bg-[#111117] p-1.5 shadow-2xl ${
          align === 'right' ? 'origin-top-right' : 'origin-top-left'
        }`}
      >
        {showSearch && (
          <div className="sticky -top-1.5 z-10 -mt-1.5 bg-[#111117] pt-1.5 pb-1.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                ref={searchInputRef}
                type="text"
                role="searchbox"
                aria-label={`Search ${ariaLabel}`}
                autoComplete="off"
                data-lpignore="true"
                data-1p-ignore="true"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={handleSearchKeyDown}
                placeholder="Search..."
                className="h-8 w-full rounded-lg border border-white/10 bg-black/45 pl-8 pr-2.5 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-white/25 pointer-coarse:h-9 pointer-coarse:text-sm"
              />
            </div>
          </div>
        )}
        <div id={listboxId} role="listbox" aria-label={ariaLabel} onKeyDown={handleListboxKeyDown}>
          {visibleOptions.length === 0 ? (
            <p className="px-2.5 py-2 text-center text-xs text-zinc-500">No matches</p>
          ) : (
            visibleOptions.map((opt, index) => {
              const selected = opt.value === value;
              const focused = index === safeActiveIndex;
              return (
                <button
                  key={opt.value}
                  ref={(el) => {
                    optionRefs.current[index] = el;
                  }}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  tabIndex={focused ? 0 : -1}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => {
                    onChange(opt.value);
                    closeMenu(true);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium outline-none pointer-coarse:py-2.5 transition-colors focus-visible:ring-2 focus-visible:ring-white/40 ${
                    isField ? 'pointer-coarse:text-base' : ''
                  } ${
                    selected
                      ? 'bg-accent text-accent-fg'
                      : focused
                        ? 'bg-white/10 text-white'
                        : 'text-zinc-200 hover:bg-white/10'
                  }`}
                >
                  <span className="min-w-0 wrap-anywhere">{opt.label}</span>
                  {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                </button>
              );
            })
          )}
        </div>
      </PopoverPanel>
    </div>
  );
}
