import { describe, expect, it } from 'vitest';
import { lockScroll } from '../useScrollLock';

describe('lockScroll', () => {
  it('locks the page until every modal is closed', () => {
    const root = { style: { overflow: '' } };
    const releasePicker = lockScroll(root);
    const releaseConfirm = lockScroll(root);
    expect(root.style.overflow).toBe('hidden');
    releaseConfirm();
    releaseConfirm();
    expect(root.style.overflow).toBe('hidden');
    releasePicker();
    expect(root.style.overflow).toBe('');
  });
});
