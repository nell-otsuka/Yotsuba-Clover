import type { ComponentProps } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModalShell } from '../ModalShell';

function renderModal(props: Partial<ComponentProps<typeof ModalShell>> = {}) {
  const onClose = vi.fn();
  const modal = (patch: Partial<ComponentProps<typeof ModalShell>> = {}) => (
    <ModalShell mounted closing={false} onClose={onClose} ariaLabel="Edit Collection" {...props} {...patch}>
      <input aria-label="Name" />
    </ModalShell>
  );
  const view = render(modal());
  return {
    user: userEvent.setup(),
    onClose,
    unmount: view.unmount,
    update: (patch: Partial<ComponentProps<typeof ModalShell>>) => view.rerender(modal(patch)),
  };
}

const dialog = () => screen.getByRole('dialog', { name: 'Edit Collection' });
/** The dark area around the window. */
const backdrop = () => dialog().parentElement!;

function setFullscreen(element: Element | null) {
  Object.defineProperty(document, 'fullscreenElement', { value: element, configurable: true });
  act(() => void document.dispatchEvent(new Event('fullscreenchange')));
}

function setNarrowScreen(isNarrow: boolean) {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query) => ({ matches: isNarrow && query === '(max-width: 639px)' }) as MediaQueryList
  );
}

function swipe(dx: number, dy: number) {
  const panel = dialog();
  Object.defineProperty(panel, 'offsetHeight', { value: 400, configurable: true });
  const touch = (share: number) => ({
    touches: [{ clientX: dx * share, clientY: dy * share }],
    cancelable: true,
  });
  fireEvent.touchStart(panel, touch(0));
  fireEvent.touchMove(panel, touch(0.1));
  fireEvent.touchMove(panel, touch(1));
  fireEvent.touchEnd(panel, { touches: [], cancelable: true });
}

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, 'fullscreenElement');
});

describe('ModalShell', () => {
  it('stays visible when the player goes fullscreen and comes back', () => {
    const player = document.body.appendChild(document.createElement('div'));
    renderModal();
    expect(player).not.toContainElement(dialog());
    setFullscreen(player);
    expect(player).toContainElement(dialog());
    setFullscreen(null);
    expect(player).not.toContainElement(dialog());
    expect(document.body).toContainElement(dialog());
    player.remove();
  });

  it('stops following fullscreen once it is gone', () => {
    const added = vi.spyOn(document, 'addEventListener');
    const removed = vi.spyOn(document, 'removeEventListener');
    const { unmount } = renderModal();
    const listeners = added.mock.calls.filter(([type]) => type === 'fullscreenchange');
    expect(listeners).toHaveLength(1);
    unmount();
    expect(removed).toHaveBeenCalledWith('fullscreenchange', listeners[0][1]);
  });

  it('keeps what was typed, the keyboard and swiping when the player goes fullscreen', async () => {
    setNarrowScreen(true);
    const player = document.body.appendChild(document.createElement('div'));
    const { user, onClose } = renderModal({ variant: 'sheet' });
    const name = screen.getByRole('textbox', { name: 'Name' });
    await user.type(name, 'Mystery');
    setFullscreen(player);
    expect(player).toContainElement(name);
    expect(name).toHaveValue('Mystery');
    expect(name).toHaveFocus();
    swipe(0, 300);
    expect(onClose).toHaveBeenCalledTimes(1);
    player.remove();
  });

  it('closes on a click next to the window, not on one inside it', async () => {
    const { user, onClose } = renderModal();
    await user.click(dialog());
    await user.click(screen.getByRole('textbox', { name: 'Name' }));
    expect(onClose).not.toHaveBeenCalled();
    await user.click(backdrop());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('stays open when text is selected with the mouse beyond its edge', async () => {
    const { user, onClose } = renderModal();
    await user.pointer([
      { keys: '[MouseLeft>]', target: screen.getByRole('textbox', { name: 'Name' }) },
      { keys: '[/MouseLeft]', target: backdrop() },
    ]);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('stays open when the mouse is pressed next to it and let go inside it', () => {
    const { onClose } = renderModal();
    fireEvent.mouseDown(backdrop());
    fireEvent.mouseUp(dialog());
    // The browser clicks what both have in common
    fireEvent.click(backdrop());
    expect(onClose).not.toHaveBeenCalled();
  });

  it('ignores a click whose press began before it was open', () => {
    const { onClose } = renderModal();
    fireEvent.click(backdrop());
    expect(onClose).not.toHaveBeenCalled();
  });

  it('is a modal dialog as a sheet, and closes by Escape and by a click next to it', async () => {
    const { user, onClose } = renderModal({ variant: 'sheet' });
    expect(dialog()).toHaveAttribute('aria-modal', 'true');
    expect(dialog()).toHaveFocus();
    await user.click(dialog());
    expect(onClose).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
    await user.click(backdrop());
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('does not answer Escape or a swipe while it is on its way out', async () => {
    setNarrowScreen(true);
    const { user, onClose, update } = renderModal({ variant: 'sheet' });
    update({ closing: true });
    await user.keyboard('{Escape}');
    swipe(0, 300);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes a sheet on a phone by swiping it down, and in no other direction', () => {
    setNarrowScreen(true);
    const { onClose } = renderModal({ variant: 'sheet' });
    swipe(0, -300);
    swipe(300, 0);
    expect(onClose).not.toHaveBeenCalled();
    swipe(0, 300);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a sheet on a wide screen', 'sheet', false],
    ['a window in the middle', 'center', true],
    ['a window over the whole screen', 'fullscreen', true],
  ] as const)('does not close %s by swiping', (_name, variant, isNarrow) => {
    setNarrowScreen(isNarrow);
    const { onClose } = renderModal({ variant });
    swipe(0, 300);
    expect(onClose).not.toHaveBeenCalled();
  });
});
