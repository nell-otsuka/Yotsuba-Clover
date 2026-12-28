import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ToastNotice } from '../../../types';
import { ToastStack } from '../ToastStack';

const toasts: ToastNotice[] = [
  { id: 1, title: 'Saved', tone: 'success' },
  { id: 2, title: 'Info note', tone: 'neutral' },
  { id: 3, title: 'Heads up', tone: 'warning' },
];

afterEach(() => Reflect.deleteProperty(document, 'fullscreenElement'));

describe('ToastStack', () => {
  it('is there for screen readers before the first message', () => {
    render(<ToastStack toasts={[]} onDismiss={vi.fn()} />);
    expect(document.querySelector('[aria-live="polite"]')).toBeInTheDocument();
  });

  it('interrupts a screen reader only for a warning', () => {
    render(<ToastStack toasts={toasts} onDismiss={vi.fn()} />);
    expect(screen.getAllByRole('status').map((t) => t.textContent)).toEqual(['Saved', 'Info note']);
    expect(screen.getAllByRole('alert').map((t) => t.textContent)).toEqual(['Heads up']);
  });

  it('dismisses the message whose button is pressed', async () => {
    const onDismiss = vi.fn();
    render(<ToastStack toasts={toasts} onDismiss={onDismiss} />);
    await userEvent.click(screen.getAllByRole('button', { name: 'Dismiss notification' })[1]);
    expect(onDismiss).toHaveBeenCalledExactlyOnceWith(2);
  });

  it('is visible over a fullscreen player', () => {
    const player = document.body.appendChild(document.createElement('div'));
    const { unmount } = render(<ToastStack toasts={toasts} onDismiss={vi.fn()} />);
    expect(player).not.toContainElement(screen.getByRole('alert'));
    Object.defineProperty(document, 'fullscreenElement', { value: player, configurable: true });
    act(() => void document.dispatchEvent(new Event('fullscreenchange')));
    expect(player).toContainElement(screen.getByRole('alert'));
    unmount();
    player.remove();
  });
});
