import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const popoverProps = vi.hoisted(() => ({
  calls: [] as Record<string, unknown>[],
}));

vi.mock('../PopoverPanel', () => ({
  PopoverPanel: (props: Record<string, unknown>) => {
    popoverProps.calls.push(props);
    return null;
  },
}));

import { ChatColorButton, ChatColorSwatches } from '../ChatColorPicker';

describe('ChatColorPicker', () => {
  it('keeps border on base class of swatches so selected state causes zero layout shift', () => {
    const html = renderToStaticMarkup(<ChatColorSwatches value="#38bdf8" onChange={() => {}} />);
    expect(html).toContain('rounded-full border');
    expect(html).toContain('border-transparent');
    expect(html).toContain('border-white/15');
  });

  it('passes direction=up to PopoverPanel in ChatColorButton', () => {
    popoverProps.calls.length = 0;
    renderToStaticMarkup(<ChatColorButton value="#38bdf8" onChange={() => {}} />);
    expect(popoverProps.calls.at(-1)?.direction).toBe('up');
  });
});
