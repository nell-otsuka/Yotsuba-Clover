import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CHAT_COLOR_PRESETS } from '../../../utils/chatColor';
import { ChatColorButton, ChatColorSwatches } from '../ChatColorPicker';

const [first, second] = CHAT_COLOR_PRESETS;
const swatch = (label: string) => screen.getByRole('button', { name: `Chat Color: ${label}` });

describe('ChatColorSwatches', () => {
  it('shows which color is chosen and picks another one', async () => {
    const onChange = vi.fn();
    render(<ChatColorSwatches value={first.hex} onChange={onChange} />);
    expect(screen.getAllByRole('button', { pressed: true })).toEqual([swatch(first.label)]);
    await userEvent.click(swatch(second.label));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(second.hex);
  });
});

describe('ChatColorButton', () => {
  const isClosed = () =>
    waitFor(() => expect(screen.queryAllByRole('button', { name: /^Chat Color:/ })).toHaveLength(0));

  it('closes after a color is picked, on Escape and on a click elsewhere', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ChatColorButton value={first.hex} onChange={onChange} />);
    const trigger = screen.getByRole('button', { name: 'Chat Color' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await user.click(swatch(second.label));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(second.hex);
    await isClosed();

    await user.click(trigger);
    await user.keyboard('{Escape}');
    await isClosed();

    await user.click(trigger);
    await user.click(document.body);
    await isClosed();
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
