import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CHAT_COLOR_PRESETS } from '../../../utils/chatColor';
import { ChatColorButton, ChatColorSwatches } from '../ChatColorPicker';

const [first, second] = CHAT_COLOR_PRESETS;
const last = CHAT_COLOR_PRESETS[CHAT_COLOR_PRESETS.length - 1];
const swatch = (label: string) => screen.getByRole('button', { name: `Chat Color: ${label}` });

describe('ChatColorSwatches', () => {
  it('shows which color is chosen and picks another one', async () => {
    const onChange = vi.fn();
    render(<ChatColorSwatches value={first.hex} onChange={onChange} />);
    expect(screen.getAllByRole('button', { pressed: true })).toEqual([swatch(first.label)]);
    await userEvent.click(swatch(second.label));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(second.hex);
  });

  it('takes the focus when it opens, but not when a color is picked later', () => {
    const view = render(<ChatColorSwatches value={first.hex} onChange={vi.fn()} autoFocusSelected />);
    expect(swatch(first.label)).toHaveFocus();
    swatch(last.label).focus();
    view.rerender(<ChatColorSwatches value={second.hex} onChange={vi.fn()} autoFocusSelected />);
    expect(swatch(last.label)).toHaveFocus();
  });

  it('supports arrow, Home, and End keyboard navigation across swatches', async () => {
    const user = userEvent.setup();
    render(<ChatColorSwatches value={first.hex} onChange={vi.fn()} />);
    swatch(first.label).focus();
    expect(swatch(first.label)).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    expect(swatch(second.label)).toHaveFocus();

    await user.keyboard('{End}');
    expect(swatch(last.label)).toHaveFocus();

    await user.keyboard('{Home}');
    expect(swatch(first.label)).toHaveFocus();

    await user.keyboard('{ArrowLeft}');
    expect(swatch(last.label)).toHaveFocus();
  });
});

describe('ChatColorButton', () => {
  const isClosed = () =>
    waitFor(() => expect(screen.queryAllByRole('button', { name: /^Chat Color:/ })).toHaveLength(0));

  it('closes after a color is picked, on Escape and on a click elsewhere, restoring focus appropriately', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ChatColorButton value={first.hex} onChange={onChange} />);
    const trigger = screen.getByRole('button', { name: 'Chat Color' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');

    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(swatch(first.label)).toHaveFocus();
    await user.click(swatch(second.label));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(second.hex);
    expect(trigger).toHaveFocus();
    await isClosed();

    trigger.focus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('dialog', { name: 'Chat Color' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(trigger).toHaveFocus();
    await isClosed();

    await user.click(trigger);
    await user.click(document.body);
    await isClosed();
    expect(trigger).not.toHaveFocus();
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
