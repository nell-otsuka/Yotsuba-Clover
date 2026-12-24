import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createItem } from '../../../utils/__tests__/fixtures';

const hookState = vi.hoisted(() => ({
  slots: [] as unknown[],
  index: 0,
  reset() {
    this.slots = [];
    this.index = 0;
  },
}));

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
    useEffect: () => {},
  };
});

import { DetailSpecsCard } from '../DetailSpecsCard';

function collectElements(node: ReactNode, out: ReactElement[] = []): ReactElement[] {
  if (Array.isArray(node)) {
    for (const child of node) collectElements(child, out);
    return out;
  }
  if (!isValidElement(node)) return out;
  out.push(node);
  const props = node.props as { children?: ReactNode };
  if (props.children) collectElements(props.children, out);
  return out;
}

function collectText(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectText).join('');
  if (isValidElement(node)) {
    return collectText((node.props as { children?: ReactNode }).children);
  }
  return '';
}

afterEach(() => {
  hookState.reset();
});

describe('DetailSpecsCard', () => {
  it('renders only remaining studios when expanded so the primary studio is not duplicated', () => {
    const item = createItem({
      studio: 'Madhouse',
      studios: ['Madhouse', 'Aniplex', 'MAPPA'],
    });
    const render = () => {
      hookState.index = 0;
      return DetailSpecsCard({ item, seasonGroups: [], canViewAdmin: false });
    };

    const collapsed = render();
    expect(collectText(collapsed)).toContain('Madhouse');
    expect(collectText(collapsed)).toContain('+2');
    expect(collectText(collapsed)).not.toContain('Aniplex');

    const toggle = collectElements(collapsed).find(
      (el) => el.type === 'button' && (el.props as { 'aria-expanded'?: boolean })['aria-expanded'] === false
    ) as ReactElement<{ onClick: () => void }>;
    toggle.props.onClick();

    const expanded = render();
    const expandedText = collectText(expanded);
    expect(expandedText).toContain('Aniplex, MAPPA');
    expect(expandedText.match(/Madhouse/g)?.length).toBe(1);
  });
});
