import type { FunctionComponent, ReactElement, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createItem } from '../../../utils/__tests__/fixtures';

interface HookInstance {
  slots: unknown[];
  index: number;
  effects: Array<{ fn: () => void | (() => void); deps?: unknown[]; slotIdx: number }>;
  prevDeps: Array<unknown[] | undefined>;
  idCounter: number;
}

function createHookInstance(): HookInstance {
  return { slots: [], index: 0, effects: [], prevDeps: [], idCounter: 0 };
}

const runtime = vi.hoisted(() => ({
  current: null as HookInstance | null,
  instances: new Map<string, HookInstance>(),
  escapeHandlers: [] as Array<{ enabled: boolean; cb: () => void }>,
  getState: vi.fn(),
  search: vi.fn(),
  getSeriesState: vi.fn(),
  reset() {
    this.current = null;
    this.instances.clear();
    this.escapeHandlers = [];
    this.getState.mockReset();
    this.search.mockReset();
    this.getSeriesState.mockReset();
  },
}));

vi.mock('../../../hooks/useFeatures', async () => {
  const { ALL_SERVICES, readFeatures } = await import('../../../utils/features');
  return { useFeatures: () => readFeatures(ALL_SERVICES) };
});

vi.mock('react', async () => {
  const actual = await vi.importActual<typeof import('react')>('react');
  const getInst = () => {
    if (!runtime.current) throw new Error('Hook called outside render');
    return runtime.current;
  };
  return {
    ...actual,
    useState: (init: unknown) => {
      const inst = getInst();
      const idx = inst.index++;
      if (!(idx in inst.slots)) {
        inst.slots[idx] = typeof init === 'function' ? (init as () => unknown)() : init;
      }
      const setState = (next: unknown) => {
        inst.slots[idx] =
          typeof next === 'function'
            ? (next as (prev: unknown) => unknown)(inst.slots[idx])
            : next;
      };
      return [inst.slots[idx], setState];
    },
    useRef: (init: unknown) => {
      const inst = getInst();
      const idx = inst.index++;
      if (!(idx in inst.slots)) {
        inst.slots[idx] = { current: init };
      }
      return inst.slots[idx];
    },
    useMemo: (fn: () => unknown) => {
      getInst().index++;
      return fn();
    },
    useCallback: <T,>(fn: T) => {
      getInst().index++;
      return fn;
    },
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) => {
      const inst = getInst();
      const slotIdx = inst.index++;
      inst.effects.push({ fn, deps, slotIdx });
    },
    useId: () => {
      const inst = getInst();
      const idx = inst.index++;
      if (!(idx in inst.slots)) {
        inst.slots[idx] = `sub-id-${++inst.idCounter}`;
      }
      return inst.slots[idx];
    },
  };
});

vi.mock('../../../hooks/usePresence', () => ({
  usePresence: (open: boolean) => ({ mounted: open, closing: false }),
}));

vi.mock('../../../hooks/useEscapeKey', () => ({
  useEscapeKey: (enabled: boolean, cb: () => void) => {
    runtime.escapeHandlers.push({ enabled, cb });
  },
}));

vi.mock('../../../api/subtitlesApi', () => ({
  subtitlesApi: {
    getState: runtime.getState,
    search: runtime.search,
    getSeriesState: runtime.getSeriesState,
    download: vi.fn(),
    remove: vi.fn(),
    setVisibility: vi.fn(),
    setVisibilityBatch: vi.fn(),
  },
}));

vi.mock('../ModalShell', () => ({
  ModalShell: ({ children }: { children: ReactNode }) => children,
}));

import { SubtitlesModal } from '../SubtitlesModal';

function renderComponent(key: string, element: { type: unknown; props: unknown }) {
  let inst = runtime.instances.get(key);
  if (!inst) {
    inst = createHookInstance();
    runtime.instances.set(key, inst);
  }
  inst.index = 0;
  inst.effects = [];
  runtime.current = inst;
  const Type = element.type as FunctionComponent<Record<string, unknown>>;
  const tree = Type(element.props as Record<string, unknown>);
  runtime.current = null;
  return { tree, inst };
}

function flushEffects(inst: HookInstance) {
  const queue = inst.effects.splice(0, inst.effects.length);
  for (const entry of queue) {
    const prev = inst.prevDeps[entry.slotIdx];
    const changed =
      !prev ||
      !entry.deps ||
      prev.length !== entry.deps.length ||
      entry.deps.some((v, i) => !Object.is(v, prev[i]));
    if (changed) {
      inst.prevDeps[entry.slotIdx] = entry.deps;
      entry.fn();
    }
  }
}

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

function getElementRef(el: ReactElement<Record<string, unknown>>): unknown {
  return el.props?.ref ?? (el as unknown as { ref?: unknown }).ref;
}

function makeSeriesItem() {
  return createItem({
    id: 'series-1',
    tmdbId: 42,
    jellyfinId: 'jf-series-1',
    format: 'anime-series',
    episodes: [
      {
        number: 1,
        season: 0,
        title: 'Special 1',
        overview: '',
        durationMin: 24,
        airDate: '',
        still: '',
        downloaded: true,
        watched: false,
        jellyfinEpisodeId: 'ep-0-1',
      },
      {
        number: 1,
        season: 1,
        title: 'Ep 1',
        overview: '',
        durationMin: 24,
        airDate: '',
        still: '',
        downloaded: true,
        watched: false,
        jellyfinEpisodeId: 'ep-1-1',
      },
      {
        number: 2,
        season: 1,
        title: 'Ep 2',
        overview: '',
        durationMin: 24,
        airDate: '',
        still: '',
        downloaded: true,
        watched: false,
        jellyfinEpisodeId: 'ep-1-2',
      },
    ],
  });
}

afterEach(() => {
  runtime.reset();
});

describe('SubtitlesModal accessibility and layout', () => {
  it('renders accent segmented tabs with aria-controls, roving tabIndex, stable scrollbar gutter, and arrow-key navigation', () => {
    runtime.getState.mockResolvedValue({ providers: [], tracks: [] });
    runtime.search.mockResolvedValue({ providers: [], results: [] });
    runtime.getSeriesState.mockResolvedValue({ totalEpisodes: 3, tracks: [] });

    const item = makeSeriesItem();
    const render = () => {
      const modal = renderComponent('modal', {
        type: SubtitlesModal,
        props: { request: { item, season: 0, episode: 1 }, onClose: vi.fn() },
      });
      const shell = modal.tree as ReactElement<{ children: ReactElement }>;
      return renderComponent('manager', shell.props.children);
    };

    let { tree } = render();
    const tablist = findElements(tree, (el) => el.props?.role === 'tablist')[0];
    expect(tablist).toBeDefined();
    expect(String(tablist.props.className)).toContain('p-1');

    const panel = findElements(tree, (el) => el.props?.id === 'subtitles-scope-panel')[0];
    expect(panel).toBeDefined();
    expect(panel.props.role).toBe('tabpanel');
    expect(panel.props['aria-labelledby']).toBe('subtitles-tab-episode');
    expect(String(panel.props.className)).toContain('[scrollbar-gutter:stable]');

    const tabs = findElements(tree, (el) => el.props?.role === 'tab');
    expect(tabs).toHaveLength(3);
    expect(String(tabs[0].props.className)).toContain('bg-accent text-accent-fg');
    expect(String(tabs[0].props.className)).toContain('font-semibold');
    expect(tabs[0].props['aria-controls']).toBe('subtitles-scope-panel');
    expect(tabs[0].props.tabIndex).toBe(0);
    expect(tabs[1].props.tabIndex).toBe(-1);
    expect(tabs[1].props.children).toBe('Specials');

    const focusSpies = [vi.fn(), vi.fn(), vi.fn()];
    tabs.forEach((t, i) => {
      const refCb = getElementRef(t) as ((el: unknown) => void) | undefined;
      refCb?.({ focus: focusSpies[i] });
    });

    const onKeyDown = tablist.props.onKeyDown as (e: { key: string; preventDefault: () => void }) => void;
    const preventDefault = vi.fn();
    onKeyDown({ key: 'ArrowRight', preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(focusSpies[1]).toHaveBeenCalledTimes(1);

    ({ tree } = render());
    const afterRight = findElements(tree, (el) => el.props?.role === 'tab');
    expect(afterRight[1].props['aria-selected']).toBe(true);
    expect(String(afterRight[1].props.className)).toContain('bg-accent text-accent-fg');

    const tablistAfterRight = findElements(tree, (el) => el.props?.role === 'tablist')[0];
    const onKeyDownRight = tablistAfterRight.props.onKeyDown as (e: { key: string; preventDefault: () => void }) => void;
    onKeyDownRight({ key: 'ArrowLeft', preventDefault });
    ({ tree } = render());
    const afterLeft = findElements(tree, (el) => el.props?.role === 'tab');
    expect(afterLeft[0].props['aria-selected']).toBe(true);

    const tablistAfterLeft = findElements(tree, (el) => el.props?.role === 'tablist')[0];
    const onKeyDownLeft = tablistAfterLeft.props.onKeyDown as (e: { key: string; preventDefault: () => void }) => void;
    onKeyDownLeft({ key: 'ArrowLeft', preventDefault });
    expect(focusSpies[2]).toHaveBeenCalledTimes(1);

    ({ tree } = render());
    const afterWrap = findElements(tree, (el) => el.props?.role === 'tab');
    expect(afterWrap[2].props['aria-selected']).toBe(true);
  });

  it('marks error banners with role=alert and makes provider warning tooltips keyboard-focusable and edge-aware', async () => {
    runtime.getState.mockRejectedValueOnce(new Error('State load failed'));
    runtime.search.mockRejectedValueOnce(new Error('Search failed'));

    const item = makeSeriesItem();
    const renderManager = () => {
      const modal = renderComponent('modal', {
        type: SubtitlesModal,
        props: { request: { item, season: 1, episode: 1 }, onClose: vi.fn() },
      });
      const shell = modal.tree as ReactElement<{ children: ReactElement }>;
      return renderComponent('manager', shell.props.children);
    };

    const first = renderManager();
    flushEffects(first.inst);
    await new Promise((r) => setTimeout(r, 0));

    let { tree } = renderManager();
    const alerts = findElements(tree, (el) => el.props?.role === 'alert');
    expect(alerts.map((a) => a.props.children)).toEqual(['State load failed', 'Search failed']);

    runtime.getState.mockResolvedValueOnce({
      providers: [
        { name: 'opensubtitlescom', status: 'DownloadLimitExceeded', retry: 'in 2h', healthy: false },
      ],
      tracks: [],
    });
    runtime.search.mockResolvedValueOnce({ providers: [], results: [] });

    runtime.instances.clear();
    const second = renderManager();
    flushEffects(second.inst);
    await new Promise((r) => setTimeout(r, 0));

    ({ tree } = renderManager());
    const badgeEl = findElements(
      tree,
      (el) => typeof el.type === 'function' && el.type.name === 'ProviderWarningBadge'
    )[0];
    expect(badgeEl).toBeDefined();

    const renderBadge = () => renderComponent('badge', badgeEl);
    let badge = renderBadge();
    const btn = findElements(badge.tree, (el) => el.type === 'button')[0];
    const tooltip = findElements(badge.tree, (el) => el.props?.role === 'tooltip')[0];
    expect(btn).toBeDefined();
    expect(String(btn.props.className)).toContain('focus-visible:');
    expect(btn.props['aria-describedby']).toBe(tooltip.props.id);
    expect(String(tooltip.props.className)).toContain('group-focus-within:opacity-100');
    expect(String(tooltip.props.className)).toContain('left-0');

    // Simulate trigger near the right edge of the dialog so tooltip flips to right-0.
    const dialog = {
      getBoundingClientRect: () => ({ left: 100, right: 500 }),
    };
    const btnRef = getElementRef(btn) as { current: unknown };
    const tipRef = getElementRef(tooltip) as { current: unknown };
    btnRef.current = {
      getBoundingClientRect: () => ({ left: 460, right: 480 }),
      closest: () => dialog,
    };
    tipRef.current = {
      getBoundingClientRect: () => ({ width: 200 }),
    };

    (btn.props.onFocus as () => void)();
    badge = renderBadge();
    const flippedTooltip = findElements(badge.tree, (el) => el.props?.role === 'tooltip')[0];
    expect(String(flippedTooltip.props.className)).toContain('right-0');
    expect(String(flippedTooltip.props.className)).not.toContain('left-0');

    // Pressing Escape while focused dismisses the tooltip.
    const activeEsc = runtime.escapeHandlers.filter((h) => h.enabled).at(-1);
    expect(activeEsc).toBeDefined();
    activeEsc!.cb();
    badge = renderBadge();
    const dismissedTooltip = findElements(badge.tree, (el) => el.props?.role === 'tooltip')[0];
    expect(String(dismissedTooltip.props.className)).not.toContain('group-focus-within:opacity-100');
  });
});
