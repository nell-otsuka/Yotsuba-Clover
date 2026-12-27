import { afterEach, describe, expect, it, vi } from 'vitest';
import { supportsPipToggle } from '../../hooks/useFullscreenContainer';

describe('supportsPipToggle', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns true when standard document.pictureInPictureEnabled is true', () => {
    vi.stubGlobal('document', { pictureInPictureEnabled: true });
    expect(supportsPipToggle()).toBe(true);
  });

  it('returns false when standard video PiP is unavailable, even if documentPictureInPicture exists', () => {
    vi.stubGlobal('document', { pictureInPictureEnabled: false });
    vi.stubGlobal('window', {
      documentPictureInPicture: { requestWindow: vi.fn() },
    });
    expect(supportsPipToggle()).toBe(false);
  });
});
