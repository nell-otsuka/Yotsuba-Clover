import type { ReactElement, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const hookState = vi.hoisted(() => ({
  slots: [] as unknown[],
  index: 0,
  effects: [] as Array<{ fn: () => void | (() => void); deps?: unknown[]; slotIdx: number }>,
  prevDeps: [] as Array<unknown[] | undefined>,
  idCounter: 0,
  escapeHandler: null as (() => void) | null,
  clickOutsideHandler: null as (() => void) | null,
  reset() {
    this.slots = [];
    this.effects = [];
    this.prevDeps = [];
    this.index = 0;
    this.idCounter = 0;
    this.escapeHandler = null;
    this.clickOutsideHandler = null;
  },
  flushEffects() {
    const queue = this.effects.splice(0, this.effects.length);
    for (const entry of queue) {
      const prev = this.prevDeps[entry.slotIdx];
      const changed =
        !prev ||
        !entry.deps ||
        prev.length !== entry.deps.length ||
        entry.deps.some((v, i) => !Object.is(v, prev[i]));
      if (changed) {
        this.prevDeps[entry.slotIdx] = entry.deps;
        entry.fn();
      }
    }
  },
}));

vi.mock('react', async () => {
  const actual = await vi.importActual<typeof import('react')>('react');
  return {
    ...actual,
    useState: (init: unknown) => {
      const idx = hookState.index++;
      if (!(idx in hookState.slots)) {
        hookState.slots[idx] = typeof init === 'function' ? (init as () => unknown)() : init;
      }
      const setState = (next: unknown) => {
        hookState.slots[idx] =
          typeof next === 'function'
            ? (next as (prev: unknown) => unknown)(hookState.slots[idx])
            : next;
      };
      return [hookState.slots[idx], setState];
    },
    useRef: (init: unknown) => {
      const idx = hookState.index++;
      if (!(idx in hookState.slots)) {
        hookState.slots[idx] = { current: init };
      }
      return hookState.slots[idx];
    },
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) => {
      const slotIdx = hookState.index++;
      hookState.effects.push({ fn, deps, slotIdx });
    },
    useId: () => {
      const idx = hookState.index++;
      if (!(idx in hookState.slots)) {
        hookState.slots[idx] = `sel-${++hookState.idCounter}`;
      }
      return hookState.slots[idx];
    },
  };
});

vi.mock('../../../hooks/useEscapeKey', () => ({
  useEscapeKey: (enabled: boolean, onClose: () => void) => {
    hookState.escapeHandler = enabled ? onClose : null;
  },
}));

vi.mock('../../../hooks/useClickOutside', () => ({
  useClickOutside: (_refs: unknown, enabled: boolean, onClose: () => void) => {
    hookState.clickOutsideHandler = enabled ? onClose : null;
  },
}));

vi.mock('../PopoverPanel', () => ({
  PopoverPanel: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? children : null,
}));

import { SelectMenu } from '../SelectMenu';

function findElements(
  node: unknown,
  predicate: (el: ReactElement<Record<string, unknown>>) => boolean
): ReactElement<Record<string, unknown>>[] {
  const out: ReactElement<Record<string, unknown>>[] = [];
  const visit = (cur: unknown) => {
    if (!cur || typeof cur !== 'object') return;
    if (Array.isArray(cur)) {
      for (const item of cur) visit(item);
      return;
    }
    const el = cur as ReactElement<Record<string, unknown>>;
    if (predicate(el)) out.push(el);
    if (el.props && 'children' in el.props) visit(el.props.children);
  };
  visit(node);
  return out;
}

function renderMenu<T extends string>(props: Parameters<typeof SelectMenu<T>>[0]) {
  hookState.index = 0;
  hookState.effects = [];
  const tree = SelectMenu(props);
  hookState.flushEffects();
  return tree;
}

afterEach(() => {
  hookState.reset();
});

describe('SelectMenu keyboard navigation and focus restoration', () => {
  const options = [
    { value: 'a' as const, label: 'Alpha' },
    { value: 'b' as const, label: 'Beta' },
    { value: 'c' as const, label: 'Gamma' },
  ];

  it('supports role=listbox, ArrowUp/ArrowDown/Home/End/Enter navigation, and restores focus on close', () => {
    const onChange = vi.fn();
    const triggerFocus = vi.fn();
    const optionFocus = [vi.fn(), vi.fn(), vi.fn()];
    const props = { ariaLabel: 'Sort order', value: 'a' as const, options, onChange };

    let tree = renderMenu(props);
    const trigger = findElements(tree, (el) => el.props?.['aria-haspopup'] === 'listbox')[0];
    // Attach fake trigger element to triggerRef (slot 3: state open=0, activeIndex=1, rootRef=2, triggerRef=3).
    (hookState.slots[3] as { current: unknown }).current = { focus: triggerFocus };

    // Open menu via ArrowDown on trigger.
    (trigger.props.onKeyDown as (e: { key: string; preventDefault: () => void }) => void)({
      key: 'ArrowDown',
      preventDefault: vi.fn(),
    });
    tree = renderMenu(props);

    const listbox = findElements(tree, (el) => el.props?.role === 'listbox')[0];
    expect(listbox).toBeDefined();
    const optEls = findElements(tree, (el) => el.props?.role === 'option');
    expect(optEls).toHaveLength(3);
    optEls.forEach((opt, i) => {
      const refFn = (opt.props.ref ?? (opt as unknown as { ref?: (el: unknown) => void }).ref) as
        | ((el: unknown) => void)
        | undefined;
      refFn?.({ focus: optionFocus[i] });
    });

    const sendListboxKey = (key: string) => {
      const currentListbox = findElements(tree, (el) => el.props?.role === 'listbox')[0];
      const preventDefault = vi.fn();
      (currentListbox.props.onKeyDown as (e: { key: string; preventDefault: () => void }) => void)({
        key,
        preventDefault,
      });
      tree = renderMenu(props);
      return preventDefault;
    };

    expect(sendListboxKey('ArrowDown')).toHaveBeenCalled();
    expect(optionFocus[1]).toHaveBeenCalled();

    sendListboxKey('End');
    expect(optionFocus[2]).toHaveBeenCalled();

    sendListboxKey('Home');
    expect(optionFocus[0]).toHaveBeenCalled();

    sendListboxKey('ArrowUp');
    expect(optionFocus[2]).toHaveBeenCalledTimes(2);

    sendListboxKey('Enter');
    expect(onChange).toHaveBeenCalledWith('c');
    expect(triggerFocus).toHaveBeenCalledTimes(1);

    // Reopen and close via Escape -> restores focus to trigger.
    renderMenu(props);
    (findElements(renderMenu(props), (el) => el.props?.['aria-haspopup'] === 'listbox')[0].props
      .onClick as () => void)();
    renderMenu(props);
    expect(hookState.escapeHandler).not.toBeNull();
    hookState.escapeHandler?.();
    expect(triggerFocus).toHaveBeenCalledTimes(2);

    // Reopen and close via click-outside -> must NOT steal focus back to trigger.
    renderMenu(props);
    (findElements(renderMenu(props), (el) => el.props?.['aria-haspopup'] === 'listbox')[0].props
      .onClick as () => void)();
    renderMenu(props);
    expect(hookState.clickOutsideHandler).not.toBeNull();
    hookState.clickOutsideHandler?.();
    expect(triggerFocus).toHaveBeenCalledTimes(2);
  });

  it('filters options live when searchable with >10 options and restores calm/active trigger state', () => {
    const manyOptions = Array.from({ length: 12 }, (_, i) => ({
      value: `opt-${i}`,
      label: i === 5 ? 'Mecha' : i === 9 ? 'Slice of Life' : `Genre ${i}`,
    }));
    const onChange = vi.fn();
    const triggerFocus = vi.fn();
    const searchFocus = vi.fn();
    const firstOptFocus = vi.fn();
    const props = {
      ariaLabel: 'Genre',
      value: 'opt-0',
      options: manyOptions,
      onChange,
      isField: true,
      searchable: true,
      isActive: false,
    };

    // Closed calm state vs active state.
    const calmTree = renderMenu(props);
    const calmTrigger = findElements(calmTree, (el) => el.props?.['aria-haspopup'] === 'listbox')[0];
    expect(String(calmTrigger.props.className)).toContain('border-white/10');
    expect(String(calmTrigger.props.className)).not.toContain('border-[var(--accent)]/45');
    (hookState.slots[3] as { current: unknown }).current = { focus: triggerFocus };

    const activeTree = renderMenu({ ...props, isActive: true });
    const activeTrigger = findElements(
      activeTree,
      (el) => el.props?.['aria-haspopup'] === 'listbox'
    )[0];
    expect(String(activeTrigger.props.className)).toContain('border-[var(--accent)]/45');

    // Open searchable menu -> renders searchbox and focuses it on effect flush.
    (activeTrigger.props.onClick as () => void)();
    let tree = renderMenu(props);
    let searchbox = findElements(tree, (el) => el.props?.role === 'searchbox')[0];
    expect(searchbox).toBeDefined();
    // Attach fake search input ref before the open effect runs (slots: open=0, activeIndex=1, rootRef=2, triggerRef=3, optionRefs=4, wasOpenRef=5, listboxId=6, search=7, searchInputRef=8).
    (hookState.slots[5] as { current: boolean }).current = false;
    (hookState.slots[8] as { current: unknown }).current = { focus: searchFocus };
    hookState.prevDeps = [];
    tree = renderMenu(props);
    expect(searchFocus).toHaveBeenCalledTimes(1);

    // Filter case-insensitively and select via Enter.
    searchbox = findElements(tree, (el) => el.props?.role === 'searchbox')[0];
    (searchbox.props.onChange as (e: { target: { value: string } }) => void)({
      target: { value: 'mecha' },
    });
    tree = renderMenu(props);
    const optEls = findElements(tree, (el) => el.props?.role === 'option');
    expect(optEls).toHaveLength(1);
    expect(optEls[0].key).toBe('opt-5');

    // ArrowDown from search input moves focus to first filtered option.
    const refFn = (optEls[0].props.ref ?? (optEls[0] as unknown as { ref?: (el: unknown) => void }).ref) as
      | ((el: unknown) => void)
      | undefined;
    refFn?.({ focus: firstOptFocus });
    searchbox = findElements(tree, (el) => el.props?.role === 'searchbox')[0];
    (searchbox.props.onKeyDown as (e: { key: string; preventDefault: () => void }) => void)({
      key: 'ArrowDown',
      preventDefault: vi.fn(),
    });
    expect(firstOptFocus).toHaveBeenCalledTimes(1);

    // Enter from search input selects the filtered option, resets search, and restores focus.
    (searchbox.props.onKeyDown as (e: { key: string; preventDefault: () => void }) => void)({
      key: 'Enter',
      preventDefault: vi.fn(),
    });
    expect(onChange).toHaveBeenCalledWith('opt-5');
    expect(triggerFocus).toHaveBeenCalledTimes(1);
    expect(hookState.slots[7]).toBe('');

    // Reopen and type a query with no matches, then close via Escape -> clears search.
    tree = renderMenu(props);
    (findElements(tree, (el) => el.props?.['aria-haspopup'] === 'listbox')[0].props
      .onClick as () => void)();
    tree = renderMenu(props);
    searchbox = findElements(tree, (el) => el.props?.role === 'searchbox')[0];
    (searchbox.props.onChange as (e: { target: { value: string } }) => void)({
      target: { value: 'zzzzz' },
    });
    tree = renderMenu(props);
    expect(findElements(tree, (el) => el.props?.role === 'option')).toHaveLength(0);
    hookState.escapeHandler?.();
    expect(hookState.slots[7]).toBe('');
    expect(triggerFocus).toHaveBeenCalledTimes(2);
  });

  it('omits searchbox when searchable has 10 or fewer options', () => {
    const tenOptions = Array.from({ length: 10 }, (_, i) => ({
      value: `opt-${i}`,
      label: `Option ${i}`,
    }));
    const props = {
      ariaLabel: 'Short list',
      value: 'opt-0',
      options: tenOptions,
      onChange: vi.fn(),
      searchable: true,
    };
    let tree = renderMenu(props);
    (findElements(tree, (el) => el.props?.['aria-haspopup'] === 'listbox')[0].props
      .onClick as () => void)();
    tree = renderMenu(props);
    expect(findElements(tree, (el) => el.props?.role === 'searchbox')).toHaveLength(0);
  });
});
