import { describe, expect, it } from 'vitest';
import { safeImageType } from '../services/remoteArtwork.js';

describe('safeImageType', () => {
  it('lets the usual pictures through', () => {
    expect(safeImageType('image/png')).toBe('image/png');
    expect(safeImageType('Image/WebP; charset=binary')).toBe('image/webp');
    expect(safeImageType('image/jpg')).toBe('image/jpeg');
    expect(safeImageType(null)).toBe('image/jpeg');
  });

  it.each(['image/svg+xml', 'text/html', 'application/xml', 'image/png, text/html'])(
    'refuses %s',
    (type) => expect(safeImageType(type)).toBeNull()
  );
});
