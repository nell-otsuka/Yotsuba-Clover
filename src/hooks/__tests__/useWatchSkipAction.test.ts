import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { createItem } from '../../utils/__tests__/fixtures';
import { useResolvedSkipAction } from '../useWatchSkipAction';

const action = (more: object) => {
  const sequel = { title: 'Paper Fox Again', onOpen: vi.fn() };
  const params = {
    item: createItem(), hasEnded: true, nextEpObj: null, continueEp: null, sequel, endsRewatch: false,
    activeSegment: null, skipRanges: {}, outroEndsVideo: false, canUnskip: false, lastSkip: null,
    onSelectEpisode: vi.fn(), onSkipSegment: vi.fn(), onUnskip: vi.fn(), ...more,
  } as unknown as Parameters<typeof useResolvedSkipAction>[0];
  return { sequel, shown: renderHook(() => useResolvedSkipAction(params)).result.current };
};

it('offers the sequel once the last episode is over', () => {
  const { sequel, shown } = action({});
  expect(shown).toMatchObject({ kind: 'continue', label: 'Watch Paper Fox Again' });
  shown!.onClick();
  expect(sequel.onOpen).toHaveBeenCalledOnce();
});

it('goes on with the next episode first, and offers nothing while it plays or in a rewatch', () => {
  expect(action({ nextEpObj: { season: 1, number: 2 } }).shown?.label).toBe('Next Episode');
  expect(action({ hasEnded: false }).shown).toBeNull();
  expect(action({ item: createItem({ rewatch: { seasons: [1] } }) }).shown).toBeNull();
});
