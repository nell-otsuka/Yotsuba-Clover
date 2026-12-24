import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

const portalMock = vi.hoisted(() =>
  vi.fn((children: ReactNode, container: Element) => ({
    __portal: true,
    children,
    container,
  }))
);

vi.mock('react-dom', () => ({
  createPortal: portalMock,
}));

const fullscreenState = vi.hoisted(() => ({
  container: null as Element | null,
}));

vi.mock('../../../hooks/useFullscreenContainer', () => ({
  useFullscreenContainer: () => fullscreenState.container,
}));

import { ToastStack } from '../ToastStack';

afterEach(() => {
  fullscreenState.container = null;
  portalMock.mockClear();
});

describe('ToastStack', () => {
  it('renders an aria-live polite region even when empty', () => {
    const html = renderToStaticMarkup(<ToastStack toasts={[]} onDismiss={() => {}} />);
    expect(html).toContain('aria-live="polite"');
  });

  it('uses role=status for neutral/success toasts and role=alert for warning toasts', () => {
    const html = renderToStaticMarkup(
      <ToastStack
        toasts={[
          { id: 1, title: 'Saved', tone: 'success' },
          { id: 2, title: 'Info note', tone: 'neutral' },
          { id: 3, title: 'Heads up', tone: 'warning' },
        ]}
        onDismiss={() => {}}
      />
    );
    expect(html.match(/role="status"/g)?.length).toBe(2);
    expect(html.match(/role="alert"/g)?.length).toBe(1);
  });

  it('portals into the fullscreen container when available', () => {
    const fsEl = { tagName: 'DIV' } as unknown as Element;
    fullscreenState.container = fsEl;
    const result = ToastStack({
      toasts: [{ id: 1, title: 'Notice', tone: 'neutral' }],
      onDismiss: () => {},
    }) as unknown as { __portal?: boolean; container?: Element };

    expect(result.__portal).toBe(true);
    expect(result.container).toBe(fsEl);
    expect(portalMock).toHaveBeenCalledTimes(1);
    expect(portalMock).toHaveBeenCalledWith(expect.anything(), fsEl);
  });
});
