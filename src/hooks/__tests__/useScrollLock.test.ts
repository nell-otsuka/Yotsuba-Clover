import { describe, expect, it } from 'vitest';
import { lockScroll, ScrollLockRoot } from '../useScrollLock';

describe('lockScroll', () => {
  it('locks the page until every modal is closed', () => {
    const root: ScrollLockRoot = { style: { overflow: '' } };
    const releasePicker = lockScroll(root);
    const releaseConfirm = lockScroll(root);
    expect(root.style.overflow).toBe('hidden');
    expect(root.style.overscrollBehavior).toBe('contain');
    releaseConfirm();
    releaseConfirm();
    expect(root.style.overflow).toBe('hidden');
    releasePicker();
    expect(root.style.overflow).toBe('');
    expect(root.style.overscrollBehavior).toBe('');
  });

  it('compensates scrollbar width with paddingRight and restores original styles on final unlock', () => {
    const root: ScrollLockRoot = {
      style: { overflow: 'auto', paddingRight: '4px', overscrollBehavior: 'auto' },
      clientWidth: 1265,
    };
    const releaseFirst = lockScroll(root, 1280);
    expect(root.style.overflow).toBe('hidden');
    expect(root.style.overscrollBehavior).toBe('contain');
    expect(root.style.paddingRight).toBe('19px');

    const releaseSecond = lockScroll(root, 1280);
    expect(root.style.paddingRight).toBe('19px');

    releaseFirst();
    expect(root.style.overflow).toBe('hidden');
    expect(root.style.paddingRight).toBe('19px');

    releaseSecond();
    expect(root.style.overflow).toBe('auto');
    expect(root.style.paddingRight).toBe('4px');
    expect(root.style.overscrollBehavior).toBe('auto');
  });

  it('uses computedPaddingRight when inline paddingRight is empty', () => {
    const root: ScrollLockRoot = {
      style: { overflow: '' },
      clientWidth: 1264,
    };
    const release = lockScroll(root, 1280, 8);
    expect(root.style.paddingRight).toBe('24px');
    release();
    expect(root.style.paddingRight).toBe('');
  });
});
