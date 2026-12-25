import type { ReactElement, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MediaItem } from '../../../types';
import { createItem } from '../../../utils/__tests__/fixtures';

const hookState = vi.hoisted(() => ({
  slots: [] as unknown[],
  index: 0,
  effects: [] as Array<{ fn: () => void | (() => void); deps?: unknown[]; slotIdx: number }>,
  prevDeps: [] as Array<unknown[] | undefined>,
  idCounter: 0,
  reset() {
    this.slots = [];
    this.effects = [];
    this.prevDeps = [];
    this.index = 0;
    this.idCounter = 0;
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

vi.mock('../../../hooks/useFeatures', async () => {
  const { ALL_SERVICES, readFeatures } = await import('../../../utils/features');
  return { useFeatures: () => readFeatures(ALL_SERVICES) };
});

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
    useMemo: (fn: () => unknown) => {
      hookState.index++;
      return fn();
    },
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) => {
      const slotIdx = hookState.index++;
      hookState.effects.push({ fn, deps, slotIdx });
    },
    useId: () => {
      const idx = hookState.index++;
      if (!(idx in hookState.slots)) {
        hookState.slots[idx] = `cp-${++hookState.idCounter}`;
      }
      return hookState.slots[idx];
    },
  };
});

vi.mock('../../../hooks/usePresence', () => ({
  usePresence: (open: boolean) => ({ mounted: open, closing: false }),
}));

vi.mock('../../../hooks/useDiscoverSearch', () => ({
  useDiscoverSearch: () => discover,
}));

vi.mock('../ModalShell', () => ({
  ModalShell: ({ children }: { children: ReactNode }) => children,
}));

const discover = vi.hoisted(() => ({
  items: [] as MediaItem[],
  loading: false,
  failed: false,
}));

import { CommandPalette } from '../CommandPalette';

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

function renderPalette(props: Parameters<typeof CommandPalette>[0]) {
  hookState.index = 0;
  hookState.effects = [];
  const tree = CommandPalette(props);
  hookState.flushEffects();
  return tree;
}

afterEach(() => {
  hookState.reset();
});

describe('CommandPalette keyboard navigation and secondary studios', () => {
  const items = [
    createItem({
      id: '1',
      tmdbId: 1,
      title: 'Alpha',
      studio: 'Studio A',
      studios: ['Secondary One'],
    }),
    createItem({
      id: '2',
      tmdbId: 2,
      title: 'Beta',
      studio: 'Studio B',
      studios: ['Kyoto Animation'],
    }),
    createItem({ id: '3', tmdbId: 3, title: 'Gamma', studio: 'Studio C' }),
  ];

  it('wires combobox/listbox ARIA attributes and password-manager ignore attributes', () => {
    const tree = renderPalette({
      open: true,
      canViewAdmin: true,
      items,
      onClose: vi.fn(),
      onOpenItem: vi.fn(),
    });
    const [input] = findElements(tree, (el) => el.type === 'input');
    const [listbox] = findElements(tree, (el) => el.props?.role === 'listbox');
    const options = findElements(tree, (el) => el.props?.role === 'option');

    expect(input.props.role).toBe('combobox');
    expect(input.props['aria-label']).toBe('Search titles');
    expect(input.props['aria-expanded']).toBe(true);
    expect(input.props['aria-controls']).toBe(listbox.props.id);
    expect(input.props['aria-activedescendant']).toBe(options[0].props.id);
    expect(input.props['data-lpignore']).toBe('true');
    expect(input.props['data-1p-ignore']).toBe('true');
    expect(options).toHaveLength(3);
    expect(options[0].props['aria-selected']).toBe(true);
  });

  it('navigates with ArrowDown/ArrowUp/Home/End and opens active item on Enter', () => {
    const onClose = vi.fn();
    const onOpenItem = vi.fn();
    const props = { open: true, canViewAdmin: true, items, onClose, onOpenItem };

    const getInput = () => {
      const tree = renderPalette(props);
      return {
        tree,
        input: findElements(tree, (el) => el.type === 'input')[0],
        options: findElements(tree, (el) => el.props?.role === 'option'),
      };
    };

    const sendKey = (key: string) => {
      const { input } = getInput();
      const preventDefault = vi.fn();
      (input.props.onKeyDown as (e: { key: string; preventDefault: () => void }) => void)({
        key,
        preventDefault,
      });
      return preventDefault;
    };

    // Start at index 0 -> ArrowDown -> 1 -> ArrowDown -> 2 -> ArrowUp -> 1
    expect(sendKey('ArrowDown')).toHaveBeenCalled();
    expect(getInput().options[1].props['aria-selected']).toBe(true);

    sendKey('ArrowDown');
    expect(getInput().options[2].props['aria-selected']).toBe(true);

    sendKey('ArrowUp');
    expect(getInput().options[1].props['aria-selected']).toBe(true);

    // End -> 2, Home -> 0
    sendKey('End');
    expect(getInput().options[2].props['aria-selected']).toBe(true);

    sendKey('Home');
    expect(getInput().options[0].props['aria-selected']).toBe(true);

    // Move to index 1 and open with Enter
    sendKey('ArrowDown');
    sendKey('Enter');
    expect(onOpenItem).toHaveBeenCalledWith(items[1]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('searches secondary studios and resets activeIndex on query change and reopen', () => {
    const onClose = vi.fn();
    const onOpenItem = vi.fn();
    const baseProps = { open: true, canViewAdmin: true, items, onClose, onOpenItem };

    let tree = renderPalette(baseProps);
    let input = findElements(tree, (el) => el.type === 'input')[0];
    (input.props.onKeyDown as (e: { key: string; preventDefault: () => void }) => void)({
      key: 'End',
      preventDefault: vi.fn(),
    });
    tree = renderPalette(baseProps);
    expect(findElements(tree, (el) => el.props?.role === 'option')[2].props['aria-selected']).toBe(
      true
    );

    // Querying a secondary studio filters to Beta and resets activeIndex to 0.
    input = findElements(tree, (el) => el.type === 'input')[0];
    (input.props.onChange as (e: { target: { value: string } }) => void)({
      target: { value: 'kyoto' },
    });
    tree = renderPalette(baseProps);
    const matches = findElements(tree, (el) => el.props?.role === 'option');
    expect(matches).toHaveLength(1);
    expect(matches[0].props['aria-selected']).toBe(true);
    input = findElements(tree, (el) => el.type === 'input')[0];
    (input.props.onKeyDown as (e: { key: string; preventDefault: () => void }) => void)({
      key: 'Enter',
      preventDefault: vi.fn(),
    });
    expect(onOpenItem).toHaveBeenCalledWith(items[1]);

    // Closing and reopening clears the query and resets activeIndex to 0 after effect flush.
    renderPalette({ ...baseProps, open: false });
    renderPalette({ ...baseProps, open: true });
    tree = renderPalette({ ...baseProps, open: true });
    input = findElements(tree, (el) => el.type === 'input')[0];
    expect(input.props.value).toBe('');
    expect(findElements(tree, (el) => el.props?.role === 'option')[0].props['aria-selected']).toBe(
      true
    );
  });

  it('lists Discover titles after the library, without repeating a title that is in both', () => {
    const onOpenItem = vi.fn();
    const found = createItem({
      id: 'tmdb-9',
      tmdbId: 9,
      title: 'Alphabet',
      libraryStatus: 'discover',
    });
    discover.items = [createItem({ id: 'tmdb-1', tmdbId: 1, title: 'Alpha' }), found];
    const props = { open: true, canViewAdmin: true, items, onClose: vi.fn(), onOpenItem };

    const [input] = findElements(renderPalette(props), (el) => el.type === 'input');
    (input.props.onChange as (e: { target: { value: string } }) => void)({
      target: { value: 'alpha' },
    });
    const options = findElements(renderPalette(props), (el) => el.props?.role === 'option');
    expect(options).toHaveLength(2);
    (options[1].props.onClick as () => void)();
    expect(onOpenItem).toHaveBeenCalledWith(found);
    discover.items = [];
  });
});
