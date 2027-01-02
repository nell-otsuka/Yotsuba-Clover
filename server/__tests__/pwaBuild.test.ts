import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error ESM build script has no declaration file
import { buildServiceWorkerSource, compressBuiltFiles } from '../../scripts/vitePwaPlugin.mjs';

describe('vitePwaPlugin helpers', () => {
  it('generates syntactically valid sw.js with bypass rules and caches', () => {
    const src = buildServiceWorkerSource({
      buildHash: 'abc123def456',
      shellUrls: ['/', '/index.html', '/manifest.webmanifest'],
      assetUrls: ['/assets/index-123.js', '/assets/index-123.css'],
    }) as string;

    expect(() => new Function(src)).not.toThrow();
    expect(src).toContain('abc123def456');
    expect(src).toContain('/index.html');
    expect(src).toContain('/assets/index-123.js');
    expect(src).toContain("pathname.startsWith('/api/')");
    expect(src).toContain("pathname === '/connect-anilist'");
    expect(src).toContain("pathname === '/sw.js'");
    expect(src).toContain("request.headers.has('range')");
  });

  it('writes .br and .gz files only for compressible files >= 1024 bytes', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-pwa-build-'));
    try {
      fs.mkdirSync(path.join(dir, 'assets'));
      const bigJs = 'export const x = "hello world";\n'.repeat(120);
      const tinyJs = 'export const y = 1;\n';
      const fakePng = Buffer.alloc(4096, 7);

      fs.writeFileSync(path.join(dir, 'assets', 'big.js'), bigJs);
      fs.writeFileSync(path.join(dir, 'assets', 'tiny.js'), tinyJs);
      fs.writeFileSync(path.join(dir, 'icon.png'), fakePng);

      compressBuiltFiles(dir);

      const bigBr = fs.readFileSync(path.join(dir, 'assets', 'big.js.br'));
      const bigGz = fs.readFileSync(path.join(dir, 'assets', 'big.js.gz'));
      expect(bigBr.length).toBeLessThan(bigJs.length);
      expect(bigGz.length).toBeLessThan(bigJs.length);
      expect(fs.existsSync(path.join(dir, 'assets', 'tiny.js.br'))).toBe(false);
      expect(fs.existsSync(path.join(dir, 'assets', 'tiny.js.gz'))).toBe(false);
      expect(fs.existsSync(path.join(dir, 'icon.png.br'))).toBe(false);
      expect(fs.existsSync(path.join(dir, 'icon.png.gz'))).toBe(false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
