import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { TabStrip } from '../TabStrip';

describe('TabStrip', () => {
  it('is one stop for Tab, and the arrow keys, Home and End move inside', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <TabStrip label="Pages">
        {['One', 'Two', 'Three'].map((name) => (
          <button key={name} type="button" role="tab" tabIndex={name === 'One' ? 0 : -1} onClick={() => onSelect(name)}>
            {name}
          </button>
        ))}
      </TabStrip>
    );
    const tab = (name: string) => screen.getByRole('tab', { name });
    await user.tab();
    expect(tab('One')).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(tab('Three')).toHaveFocus();
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(tab('Two')).toHaveFocus();
    await user.keyboard('{End}{Home}{ArrowRight}');
    expect(onSelect).not.toHaveBeenCalled();
    await user.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('Two');
  });
});
