import type { ReactElement, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const hookState = vi.hoisted(() => ({
  slots: [] as unknown[],
  index: 0,
  effects: [] as Array<() => void | (() => void)>,
  cleanups: [] as Array<() => void>,
  reset() {
    for (const cleanup of this.cleanups) cleanup();
    this.cleanups = [];
    this.slots = [];
    this.effects = [];
    this.index = 0;
  },
  flushEffects() {
    const queue = this.effects.splice(0, this.effects.length);
    for (const run of queue) {
      const cleanup = run();
      if (typeof cleanup === 'function') {
        this.cleanups.push(cleanup);
      }
    }
  },
}));

const portalMock = vi.hoisted(() =>
  vi.fn((children: ReactNode, container: Element) => ({
    __portal: true,
    children,
    container,
  }))
);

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
    useEffect: (fn: () => void | (() => void)) => {
      hookState.index++;
      hookState.effects.push(fn);
    },
  };
});

vi.mock('react-dom', () => ({
  createPortal: portalMock,
}));

vi.mock('../../../hooks/useDialogFocus', () => ({
  useDialogFocus: () => {},
}));

vi.mock('../../../hooks/useEscapeKey', () => ({
  useEscapeKey: () => {},
}));

vi.mock('../../../hooks/useScrollLock', () => ({
  useScrollLock: () => {},
}));

import { ModalShell } from '../ModalShell';

function installFakeDocument() {
  const listeners = new Map<string, Set<() => void>>();
  const body = { tagName: 'BODY' } as unknown as HTMLElement;
  const fsEl = { tagName: 'DIV', id: 'player' } as unknown as Element;
  const doc = {
    body,
    fullscreenElement: null as Element | null,
    addEventListener(type: string, fn: () => void) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type: string, fn: () => void) {
      listeners.get(type)?.delete(fn);
    },
    setFullscreenElement(el: Element | null) {
      doc.fullscreenElement = el;
      for (const fn of [...(listeners.get('fullscreenchange') ?? [])]) {
        fn();
      }
    },
    listenerCount(type: string) {
      return listeners.get(type)?.size ?? 0;
    },
  };
  vi.stubGlobal('document', doc);
  return { doc, body, fsEl };
}

function renderModal(props: Parameters<typeof ModalShell>[0]) {
  hookState.index = 0;
  hookState.effects = [];
  const result = ModalShell(props);
  hookState.flushEffects();
  return result as unknown as { __portal?: boolean; container?: Element; children?: ReactElement };
}

afterEach(() => {
  hookState.reset();
  portalMock.mockClear();
  vi.unstubAllGlobals();
});

describe('ModalShell', () => {
  it('portals into document.body and switches to document.fullscreenElement on fullscreenchange', () => {
    const { doc, body, fsEl } = installFakeDocument();
    const onClose = vi.fn();

    const first = renderModal({
      mounted: true,
      closing: false,
      onClose,
      ariaLabel: 'Settings',
      children: 'Content',
    });
    expect(first.__portal).toBe(true);
    expect(first.container).toBe(body);
    expect(portalMock).toHaveBeenLastCalledWith(expect.anything(), body);
    expect(doc.listenerCount('fullscreenchange')).toBe(1);

    doc.setFullscreenElement(fsEl);
    const second = renderModal({
      mounted: true,
      closing: false,
      onClose,
      ariaLabel: 'Settings',
      children: 'Content',
    });
    expect(second.container).toBe(fsEl);
    expect(portalMock).toHaveBeenLastCalledWith(expect.anything(), fsEl);

    doc.setFullscreenElement(null);
    const third = renderModal({
      mounted: true,
      closing: false,
      onClose,
      ariaLabel: 'Settings',
      children: 'Content',
    });
    expect(third.container).toBe(body);

    hookState.reset();
    expect(doc.listenerCount('fullscreenchange')).toBe(0);
  });

  it('closes only when both mousedown and click target the backdrop directly', () => {
    installFakeDocument();
    const onClose = vi.fn();

    const rendered = renderModal({
      mounted: true,
      closing: false,
      onClose,
      ariaLabel: 'Dialog',
      children: 'Inner',
    });
    const backdrop = rendered.children as ReactElement<{
      onMouseDown: (e: { target: unknown; currentTarget: unknown }) => void;
      onClick: (e: { target: unknown; currentTarget: unknown }) => void;
    }>;
    const backdropNode = { id: 'backdrop' };
    const panelNode = { id: 'panel' };

    // Drag starting inside panel and releasing on backdrop must not close.
    backdrop.props.onMouseDown({ target: panelNode, currentTarget: backdropNode });
    backdrop.props.onClick({ target: backdropNode, currentTarget: backdropNode });
    expect(onClose).not.toHaveBeenCalled();

    // Pressing on backdrop and releasing on panel must not close and resets the flag.
    backdrop.props.onMouseDown({ target: backdropNode, currentTarget: backdropNode });
    backdrop.props.onClick({ target: panelNode, currentTarget: backdropNode });
    expect(onClose).not.toHaveBeenCalled();

    // A stray click on backdrop without a prior backdrop mousedown must not close.
    backdrop.props.onClick({ target: backdropNode, currentTarget: backdropNode });
    expect(onClose).not.toHaveBeenCalled();

    // Normal click on backdrop closes.
    backdrop.props.onMouseDown({ target: backdropNode, currentTarget: backdropNode });
    backdrop.props.onClick({ target: backdropNode, currentTarget: backdropNode });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
