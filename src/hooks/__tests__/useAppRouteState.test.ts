import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createItem } from '../../utils/__tests__/fixtures';
import { FULL_HOST, readFeatures } from '../../utils/features';
import type { AppDataState } from '../useAppData';
import type { AppModalsState } from '../useAppModals';
import { useResolvedRouteState } from '../useAppRouteState';

describe('useResolvedRouteState', () => {
  it('keeps the same way back while nothing changed', () => {
    const items = [createItem({ id: 'title-1' })];
    const data = {
      accounts: { currentUser: { id: 'u-1' } },
      features: readFeatures(FULL_HOST),
      items,
      allVisibleItems: items,
      downloads: { downloads: [] },
    } as unknown as AppDataState;
    const modals = { openedExternalItem: null } as unknown as AppModalsState;
    const openedItemRef = { current: null };
    const { result, rerender } = renderHook(() =>
      useResolvedRouteState({ kind: 'title', itemId: 'title-1' }, 'title-1', data, modals, openedItemRef)
    );
    const { itemHome, selectedItem } = result.current;
    expect(selectedItem?.id).toBe('title-1');
    rerender();
    expect(result.current.itemHome).toBe(itemHome);
  });
});
