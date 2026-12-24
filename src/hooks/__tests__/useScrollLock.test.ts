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

  it('adds no paddingRight when scrollbar-gutter is stable (clientWidth unchanged)', () => {
    const root: ScrollLockRoot = {
      style: { overflow: 'auto', paddingRight: '', overscrollBehavior: 'auto' },
      clientWidth: 1265,
    };
    const release = lockScroll(root, 0);
    expect(root.style.overflow).toBe('hidden');
    expect(root.style.paddingRight).toBe('');
    release();
    expect(root.style.overflow).toBe('auto');
    expect(root.style.paddingRight).toBe('');
    expect(root.style.overscrollBehavior).toBe('auto');
  });

  it('compensates scrollbar width delta when overflow hidden widens clientWidth', () => {
    const root: ScrollLockRoot = {
      style: { overflow: 'auto', paddingRight: '4px', overscrollBehavior: 'auto' },
      get clientWidth() {
        return this.style.overflow === 'hidden' ? 1280 : 1265;
      },
    };
    const releaseFirst = lockScroll(root);
    expect(root.style.overflow).toBe('hidden');
    expect(root.style.overscrollBehavior).toBe('contain');
    expect(root.style.paddingRight).toBe('19px');

    const releaseSecond = lockScroll(root);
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
      get clientWidth() {
        return this.style.overflow === 'hidden' ? 1280 : 1264;
      },
    };
    const release = lockScroll(root, 8);
    expect(root.style.paddingRight).toBe('24px');
    release();
    expect(root.style.paddingRight).toBe('');
  });

  it('clamps negative width deltas to zero', () => {
    const root: ScrollLockRoot = {
      style: { overflow: '', paddingRight: '2px' },
      get clientWidth() {
        return this.style.overflow === 'hidden' ? 1200 : 1215;
      },
    };
    const release = lockScroll(root, 8);
    expect(root.style.paddingRight).toBe('2px');
    release();
    expect(root.style.paddingRight).toBe('2px');
  });
});
