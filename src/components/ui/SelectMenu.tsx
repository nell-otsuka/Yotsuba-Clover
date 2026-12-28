import { Check, ChevronDown, Search } from 'lucide-react';
import { useSelectMenu } from '../../hooks/useSelectMenu';
import type { SelectMenuOption } from '../../hooks/useSelectMenu';
import { PopoverPanel } from './PopoverPanel';

export type SelectOption<T extends string> = SelectMenuOption<T>;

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
  /** Floats the dropdown in the top layer so overflow-hidden containers never clip it. */
  floating?: boolean;
  /** Shows a live search input when more than 10 options are present. */
  searchable?: boolean;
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
  floating = false,
  searchable = false,
}: SelectMenuProps<T>) {
  const menu = useSelectMenu({ value, options, searchable, onChange });
  const widthClass = isField ? 'w-full' : fullWidth ? 'w-full min-w-0 sm:w-auto' : '';
  const triggerWidthClass = isField
    ? `w-full justify-between ${isTall ? 'text-sm' : 'pointer-coarse:text-base'}`
    : fullWidth
      ? 'w-full justify-between sm:w-auto'
      : '';

  return (
    <div ref={menu.rootRef} className={`relative ${widthClass}`}>
      <button
        ref={menu.triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={menu.open}
        aria-controls={menu.open ? menu.listboxId : undefined}
        onClick={() => (menu.open ? menu.closeMenu(false) : menu.openMenu())}
        onKeyDown={menu.handleTriggerKeyDown}
        className={`flex ${isTall ? 'h-10' : 'h-8'} max-w-full items-center gap-2 whitespace-nowrap pointer-coarse:h-10 rounded-xl border border-white/10 bg-surface-field px-3 ${isTall ? '' : 'text-xs'} font-medium text-zinc-200 transition-colors hover:border-white/20 hover:text-white ${triggerWidthClass}`}
      >
        <span className="grid min-w-0 text-left">
          <span className="truncate">{valueLabel ?? menu.active?.label ?? value}</span>
          {/* The widest option sets the width, so the button and its list match */}
          {!isField &&
            options.map((opt) => (
              <span key={opt.value} aria-hidden="true" className="invisible h-0 overflow-hidden pr-2">
                {opt.label}
              </span>
            ))}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-zinc-500 transition-transform duration-150 ${
            menu.open ? 'rotate-180' : ''
          }`}
        />
      </button>

      <PopoverPanel
        open={menu.open}
        floatFrom={isField || floating || menu.isClipped ? menu.triggerRef : undefined}
        className={`absolute inset-x-0 top-full z-40 mt-1.5 max-h-72 overflow-y-auto rounded-xl border border-white/15 bg-surface-elevated p-1.5 shadow-2xl ${
          align === 'right' ? 'origin-top-right' : 'origin-top-left'
        }`}
      >
        {menu.showSearch && (
          <div className="sticky -top-1.5 z-10 -mt-1.5 bg-surface-elevated pt-1.5 pb-1.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                ref={menu.searchInputRef}
                type="text"
                role="searchbox"
                aria-label={`Search ${ariaLabel}`}
                autoComplete="off"
                data-lpignore="true"
                data-1p-ignore="true"
                value={menu.search}
                onChange={(e) => menu.handleSearchChange(e.target.value)}
                onKeyDown={menu.handleSearchKeyDown}
                placeholder="Search..."
                className="h-8 w-full rounded-lg border border-white/10 bg-black/45 pl-8 pr-2.5 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-white/25 pointer-coarse:h-9 pointer-coarse:text-sm"
              />
            </div>
          </div>
        )}
        <div
          id={menu.listboxId}
          role="listbox"
          aria-label={ariaLabel}
          onKeyDown={menu.handleListboxKeyDown}
        >
          {menu.visibleOptions.length === 0 ? (
            <p className="px-2.5 py-2 text-center text-xs text-zinc-500">No matches</p>
          ) : (
            menu.visibleOptions.map((opt, index) => {
              const selected = opt.value === value;
              const focused = index === menu.safeActiveIndex;
              return (
                <button
                  key={opt.value}
                  ref={(el) => {
                    menu.optionRefs.current[index] = el;
                  }}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  tabIndex={focused ? 0 : -1}
                  onMouseEnter={() => menu.setActiveIndex(index)}
                  onClick={() => {
                    onChange(opt.value);
                    menu.closeMenu(true);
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
