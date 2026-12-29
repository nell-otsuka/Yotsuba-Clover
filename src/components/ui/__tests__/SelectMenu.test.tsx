import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SelectMenu } from '../SelectMenu';

describe('SelectMenu keyboard navigation and focus restoration', () => {
  const options = [
    { value: 'a' as const, label: 'Alpha' },
    { value: 'b' as const, label: 'Beta' },
    { value: 'c' as const, label: 'Gamma' },
  ];

  it('supports role=listbox, ArrowUp/ArrowDown/Home/End/Enter navigation, and restores focus on close', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <div>
        <SelectMenu ariaLabel="Sort order" value="a" options={options} onChange={onChange} />
        <button type="button">Outside</button>
      </div>
    );

    const trigger = screen.getByRole('button', { name: 'Sort order' });
    trigger.focus();
    await user.keyboard('{ArrowDown}');

    expect(screen.getByRole('listbox', { name: 'Sort order' })).toBeInTheDocument();
    const alpha = screen.getByRole('option', { name: 'Alpha' });
    const beta = screen.getByRole('option', { name: 'Beta' });
    const gamma = screen.getByRole('option', { name: 'Gamma' });
    expect(alpha).toHaveFocus();

    await user.keyboard('{ArrowDown}');
    expect(beta).toHaveFocus();

    await user.keyboard('{End}');
    expect(gamma).toHaveFocus();

    await user.keyboard('{Home}');
    expect(alpha).toHaveFocus();

    await user.keyboard('{ArrowUp}');
    expect(gamma).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenCalledWith('c');
    expect(trigger).toHaveFocus();
    await waitFor(() => {
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    });

    // Reopen and close via Escape -> restores focus to trigger.
    await user.click(trigger);
    expect(screen.getByRole('listbox', { name: 'Sort order' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(trigger).toHaveFocus();
    await waitFor(() => {
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    });

    // Reopen and click outside -> must NOT steal focus back to trigger.
    await user.click(trigger);
    const outside = screen.getByRole('button', { name: 'Outside' });
    await user.click(outside);
    await waitFor(() => {
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    });
    expect(trigger).not.toHaveFocus();
  });

  it('filters options live when searchable with >10 options and restores trigger focus', async () => {
    const user = userEvent.setup();
    const manyOptions = Array.from({ length: 12 }, (_, i) => ({
      value: `opt-${i}`,
      label: i === 5 ? 'Mecha' : i === 9 ? 'Slice of Life' : `Genre ${i}`,
    }));
    const onChange = vi.fn();
    render(
      <SelectMenu
        ariaLabel="Genre"
        value="opt-0"
        options={manyOptions}
        onChange={onChange}
        isField
        searchable
      />
    );

    const trigger = screen.getByRole('button', { name: 'Genre' });
    expect(trigger.className).not.toContain('pointer-coarse:text-base');
    await user.click(trigger);

    const searchbox = screen.getByRole('searchbox', { name: 'Search Genre' });
    expect(searchbox).toHaveFocus();

    await user.type(searchbox, 'mecha');
    const filtered = screen.getAllByRole('option');
    expect(filtered).toHaveLength(1);
    expect(filtered[0]).toHaveTextContent('Mecha');
    expect(filtered[0].className).not.toContain('pointer-coarse:text-base');

    await user.keyboard('{ArrowDown}');
    expect(filtered[0]).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenCalledWith('opt-5');
    expect(trigger).toHaveFocus();

    // Reopen and verify search was cleared.
    await user.click(trigger);
    expect(screen.getByRole('searchbox', { name: 'Search Genre' })).toHaveValue('');
    await user.type(screen.getByRole('searchbox', { name: 'Search Genre' }), 'zzzzz');
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    await user.keyboard('{Escape}');
    expect(trigger).toHaveFocus();
  });

  it('closes when Tab leaves it, without pulling the focus back', async () => {
    const user = userEvent.setup();
    render(
      <div>
        <SelectMenu ariaLabel="Sort order" value="a" options={options} onChange={vi.fn()} />
        <button type="button">Next</button>
      </div>
    );
    const trigger = screen.getByRole('button', { name: 'Sort order' });
    await user.click(trigger);
    await user.tab();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).not.toHaveFocus();
  });

  it('omits searchbox when searchable has 10 or fewer options', async () => {
    const user = userEvent.setup();
    const tenOptions = Array.from({ length: 10 }, (_, i) => ({
      value: `opt-${i}`,
      label: `Option ${i}`,
    }));
    render(
      <SelectMenu ariaLabel="Short list" value="opt-0" options={tenOptions} onChange={vi.fn()} searchable />
    );
    await user.click(screen.getByRole('button', { name: 'Short list' }));
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
  });

  it('floats above a box that would cut it off, and still follows the keyboard', async () => {
    HTMLElement.prototype.showPopover ??= () => undefined;
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <div style={{ overflow: 'hidden' }}>
        <SelectMenu
          ariaLabel="Start From"
          value="a"
          options={options}
          onChange={onChange}
          floating
        />
      </div>
    );
    const trigger = screen.getByRole('button', { name: 'Start From' });
    await user.click(trigger);
    const list = screen.getByRole('listbox', { name: 'Start From' });
    expect(list.parentElement?.popover).toBe('manual');
    expect(list.parentElement).toHaveStyle({ position: 'fixed' });
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onChange).toHaveBeenCalledWith('b');
    expect(trigger).toHaveFocus();
  });
});
