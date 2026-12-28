import { render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useScrollEdges } from '../useScrollEdges';

const observed: Element[] = [];
const disconnect = vi.fn();

function Row({ items }: { items: string[] }) {
  const rowRef = useRef<HTMLDivElement>(null);
  const { canRight } = useScrollEdges(rowRef, items);
  if (items.length === 0) return null;
  return (
    <div ref={rowRef} data-testid="row" data-can-right={canRight}>
      {items.join(' ')}
    </div>
  );
}

describe('useScrollEdges', () => {
  beforeEach(() => {
    observed.length = 0;
    disconnect.mockReset();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = (el: Element) => void observed.push(el);
        disconnect = disconnect;
      }
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('watches the row once, however often it renders', () => {
    const { rerender } = render(<Row items={['a']} />);
    rerender(<Row items={['a', 'b']} />);
    rerender(<Row items={['a', 'b', 'c']} />);
    expect(observed).toHaveLength(1);
    expect(disconnect).not.toHaveBeenCalled();
  });

  it('notices new content that no longer fits', () => {
    const { rerender, getByTestId } = render(<Row items={['a']} />);
    const row = getByTestId('row');
    expect(row.dataset.canRight).toBe('false');
    Object.defineProperty(row, 'scrollWidth', { value: 500 });
    Object.defineProperty(row, 'clientWidth', { value: 200 });
    rerender(<Row items={['a', 'b']} />);
    expect(row.dataset.canRight).toBe('true');
  });

  it('watches a row that comes later, and lets go of one that leaves', () => {
    const { rerender, getByTestId } = render(<Row items={[]} />);
    expect(observed).toHaveLength(0);
    rerender(<Row items={['a']} />);
    expect(observed).toEqual([getByTestId('row')]);
    rerender(<Row items={[]} />);
    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});
