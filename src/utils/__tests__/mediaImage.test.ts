import { describe, expect, it } from 'vitest';
import { buildRetryImageUrl, canRetryImageUrl } from '../mediaImage';

describe('mediaImage helpers', () => {
  it('appends retry counter cleanly whether URL already has query params or not', () => {
    expect(buildRetryImageUrl('/api/library/image/123/Primary?w=500', 0)).toBe(
      '/api/library/image/123/Primary?w=500'
    );
    expect(buildRetryImageUrl('/api/library/image/123/Primary?w=500', 1)).toBe(
      '/api/library/image/123/Primary?w=500&r=1'
    );
    expect(buildRetryImageUrl('/api/library/image/123/Primary', 2)).toBe(
      '/api/library/image/123/Primary?r=2'
    );
  });

  it('only retries server-proxied Jellyfin images', () => {
    expect(canRetryImageUrl('/api/library/image/abc/Primary?w=500')).toBe(true);
    expect(canRetryImageUrl('https://image.tmdb.org/t/p/w500/abc.jpg')).toBe(false);
    expect(canRetryImageUrl('')).toBe(false);
  });
});
