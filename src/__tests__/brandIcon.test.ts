import { describe, expect, it } from 'vitest';
import { buildFaviconDataUrl } from '../utils/brandIcon';
import { BRAND_DEFAULT_COLOR } from '../utils/theme';

describe('buildFaviconDataUrl', () => {
  it('encodes the four-leaf clover SVG with the requested hex accent', () => {
    const url = buildFaviconDataUrl('#38bdf8');
    expect(url.startsWith('data:image/svg+xml,')).toBe(true);
    const decoded = decodeURIComponent(url.slice('data:image/svg+xml,'.length));
    expect(decoded).toContain('fill="#38bdf8"');
    expect(decoded.match(/<path /g)?.length).toBe(4);
  });

  it('falls back to crimson for invalid or empty colors', () => {
    for (const bad of ['', 'red', 'javascript:alert(1)', '#xyz']) {
      const url = buildFaviconDataUrl(bad);
      const decoded = decodeURIComponent(url.slice('data:image/svg+xml,'.length));
      expect(decoded).toContain(`fill="${BRAND_DEFAULT_COLOR}"`);
    }
  });
});
