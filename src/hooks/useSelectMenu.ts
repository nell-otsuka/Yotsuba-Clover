import type { KeyboardEvent } from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import { useClickOutside } from './useClickOutside';
import { useEscapeKey } from './useEscapeKey';

export interface SelectMenuOption<T extends string> {
  value: T;
  label: string;
}

interface UseSelectMenuArgs<T extends string> {
  value: T;
  options: SelectMenuOption<T>[];
  searchable: boolean;
  onChange: (value: T) => void;
}

function resolveNavTarget(
  key: string,
  count: number,
  current: number,
  isSearch: boolean
): number | null {
  if (key === 'ArrowDown') return isSearch ? 0 : current + 1;
  if (key === 'ArrowUp') return isSearch ? count - 1 : current - 1;
  if (!isSearch && key === 'Home') return 0;
  if (!isSearch && key === 'End') return count - 1;
  return null;
}

function clampIndex(index: number, count: number): number {
  return Math.max(0, Math.min(count - 1, index));
}

function filterSelectOptions<T extends string>(
  options: SelectMenuOption<T>[],
  needle: string
): SelectMenuOption<T>[] {
  return needle ? options.filter((o) => o.label.toLowerCase().includes(needle)) : options;
}

function hasClippingAncestor(el: HTMLElement | null): boolean {
  let node = el?.parentElement ?? null;
  while (node && node !== document.body && node !== document.documentElement) {
    const { overflow, overflowX, overflowY } = window.getComputedStyle(node);
    if (/(hidden|clip|auto|scroll)/.test(`${overflow} ${overflowX} ${overflowY}`)) return true;
    node = node.parentElement;
  }
  return false;
}

function computeOpenIndex<T extends string>(
  options: SelectMenuOption<T>[],
  value: T,
  initialIndex?: number
): number {
  if (options.length === 0) return -1;
  if (initialIndex !== undefined) return clampIndex(initialIndex, options.length);
  const selectedIdx = options.findIndex((o) => o.value === value);
  return selectedIdx >= 0 ? selectedIdx : 0;
}

function handleTriggerKey(
  e: KeyboardEvent<HTMLButtonElement>,
  optionCount: number,
  openMenu: (initialIndex?: number) => void
) {
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    openMenu();
  } else if (e.key === 'ArrowUp' || e.key === 'End') {
    e.preventDefault();
    openMenu(optionCount - 1);
  } else if (e.key === 'Home') {
    e.preventDefault();
    openMenu(0);
  }
}

interface OptionKeyHandlerArgs<T extends string> {
  e: KeyboardEvent<HTMLInputElement | HTMLDivElement>;
  isSearch: boolean;
  visibleOptions: SelectMenuOption<T>[];
  safeActiveIndex: number;
  moveTo: (index: number) => void;
  onSelect: (value: T) => void;
  onLeave: () => void;
}

function handleOptionListKey<T extends string>({
  e,
  isSearch,
  visibleOptions,
  safeActiveIndex,
  moveTo,
  onSelect,
  onLeave,
}: OptionKeyHandlerArgs<T>) {
  if (e.key === 'Tab') return onLeave();
  if (!isSearch && visibleOptions.length === 0) return;
  const next = resolveNavTarget(e.key, visibleOptions.length, safeActiveIndex, isSearch);
  if (next !== null) {
    e.preventDefault();
    moveTo(next);
    return;
  }
  const targetOpt = e.key === 'Enter' ? visibleOptions[safeActiveIndex] : undefined;
  if (!targetOpt) return;
  e.preventDefault();
  onSelect(targetOpt.value);
}

/** Manages open state, filtering, focus restoration, and keyboard navigation for SelectMenu. */
export function useSelectMenu<T extends string>({
  value,
  options,
  searchable,
  onChange,
}: UseSelectMenuArgs<T>) {
  const [open, setOpen] = useState(false);
  const [isClipped, setIsClipped] = useState(false);
  const [activeIndex, setActiveIndex] = useState(() =>
    Math.max(0, options.findIndex((o) => o.value === value))
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const wasOpenRef = useRef(false);
  const listboxId = useId();
  const [search, setSearch] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  const showSearch = searchable && options.length > 10;
  const visibleOptions = filterSelectOptions(options, showSearch ? search.trim().toLowerCase() : '');
  const safeActiveIndex = visibleOptions.length > 0 ? clampIndex(activeIndex, visibleOptions.length) : -1;

  const closeMenu = (restoreFocus = false) => {
    setOpen(false);
    setSearch('');
    if (restoreFocus) triggerRef.current?.focus();
  };
  const openMenu = (initialIndex?: number) => {
    setSearch('');
    setIsClipped(hasClippingAncestor(rootRef.current));
    setActiveIndex(computeOpenIndex(options, value, initialIndex));
    setOpen(true);
  };
  useClickOutside([rootRef], open, () => closeMenu(false));
  useEscapeKey(open, () => closeMenu(true));

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      if (showSearch) searchInputRef.current?.focus();
      else if (safeActiveIndex >= 0) optionRefs.current[safeActiveIndex]?.focus();
    }
    wasOpenRef.current = open;
  }, [open, safeActiveIndex, showSearch]);

  const moveTo = (index: number) => {
    if (visibleOptions.length === 0) return;
    const next = ((index % visibleOptions.length) + visibleOptions.length) % visibleOptions.length;
    setActiveIndex(next);
    optionRefs.current[next]?.focus();
  };
  const selectAndClose = (nextValue: T) => {
    onChange(nextValue);
    closeMenu(true);
  };

  const listKeys = {
    visibleOptions, safeActiveIndex, moveTo, onSelect: selectAndClose, onLeave: () => closeMenu(false),
  };

  return {
    open, isClipped, setActiveIndex, safeActiveIndex, search, showSearch, visibleOptions,
    active: options.find((o) => o.value === value),
    rootRef, triggerRef, optionRefs, searchInputRef, listboxId, closeMenu, openMenu,
    handleTriggerKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => handleTriggerKey(e, options.length, openMenu),
    handleSearchKeyDown: (e: KeyboardEvent<HTMLInputElement>) =>
      handleOptionListKey({ e, isSearch: true, ...listKeys }),
    handleListboxKeyDown: (e: KeyboardEvent<HTMLDivElement>) =>
      handleOptionListKey({ e, isSearch: false, ...listKeys }),
    handleSearchChange: (nextSearch: string) => { setSearch(nextSearch); setActiveIndex(0); },
  };
}
