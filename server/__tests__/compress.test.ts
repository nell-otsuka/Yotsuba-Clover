import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createJsonCompression,
  createStaticCompression,
  findCompressedStaticFile,
  pickEncoding,
  staticCacheControl,
} from '../middleware/compress.js';

function listenServer(app: express.Express): Promise<{ server: http.Server; url: string }> {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Expected TCP address');
      resolve({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function fetchRaw(
  url: string,
  options: { method?: string; headers?: Record<string, string> } = {}
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const req = http.request(
      {
        hostname: parsed.hostname,
        port: parsed.port,
        path: parsed.pathname + parsed.search,
        method: options.method ?? 'GET',
        headers: options.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
        res.on('end', () =>
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) })
        );
      }
    );
    req.on('error', reject);
    req.end();
  });
}

describe('compression helpers', () => {
  it('picks br over gzip and ignores q=0 entries', () => {
    expect(pickEncoding('gzip, deflate, br')).toBe('br');
    expect(pickEncoding('br;q=0, gzip;q=1')).toBe('gzip');
    expect(pickEncoding('br;q=0, gzip;q=0')).toBeNull();
    expect(pickEncoding('deflate')).toBeNull();
    expect(pickEncoding(undefined)).toBeNull();
  });

  it('assigns immutable, no-cache, and one-day cache policies', () => {
    expect(staticCacheControl('assets/index-abc.js')).toBe('public, max-age=31536000, immutable');
    expect(staticCacheControl('/assets/style.css')).toBe('public, max-age=31536000, immutable');
    expect(staticCacheControl('')).toBe('no-cache');
    expect(staticCacheControl('index.html')).toBe('no-cache');
    expect(staticCacheControl('/sw.js')).toBe('no-cache');
    expect(staticCacheControl('icon-192.png')).toBe('public, max-age=86400');
  });

  it('rejects path traversal and null bytes in findCompressedStaticFile', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-comp-'));
    try {
      fs.writeFileSync(path.join(dir, 'index.html'), '<html></html>');
      fs.writeFileSync(path.join(dir, 'index.html.br'), zlib.brotliCompressSync(Buffer.from('<html></html>')));
      expect(findCompressedStaticFile(dir, '../secret', 'br')).toBeNull();
      expect(findCompressedStaticFile(dir, 'index.html\0.js', 'br')).toBeNull();
      expect(findCompressedStaticFile(dir, 'index.html', 'br')?.rawPath).toBe(path.join(dir, 'index.html'));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('compression middleware', () => {
  const servers: http.Server[] = [];
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(
      servers.splice(0).map((s) => new Promise<void>((resolve) => s.close(() => resolve())))
    );
    for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('serves pre-compressed static files with proper headers and skips Range requests', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-static-'));
    tempDirs.push(dir);
    fs.mkdirSync(path.join(dir, 'assets'));
    const jsBody = 'console.log("hello world");\n'.repeat(120);
    const jsPath = path.join(dir, 'assets', 'app-abc.js');
    fs.writeFileSync(jsPath, jsBody);
    fs.writeFileSync(`${jsPath}.br`, zlib.brotliCompressSync(Buffer.from(jsBody)));
    fs.writeFileSync(`${jsPath}.gz`, zlib.gzipSync(Buffer.from(jsBody)));

    const app = express();
    app.use(createStaticCompression(dir));
    app.use(express.static(dir));
    const { server, url } = await listenServer(app);
    servers.push(server);

    const brRes = await fetchRaw(`${url}/assets/app-abc.js`, {
      headers: { 'Accept-Encoding': 'gzip, br' },
    });
    expect(brRes.status).toBe(200);
    expect(brRes.headers['content-encoding']).toBe('br');
    expect(brRes.headers['vary']).toBe('Accept-Encoding');
    expect(brRes.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(brRes.headers['content-type']).toContain('javascript');
    expect(zlib.brotliDecompressSync(brRes.body).toString('utf8')).toBe(jsBody);

    const gzRes = await fetchRaw(`${url}/assets/app-abc.js`, {
      headers: { 'Accept-Encoding': 'gzip' },
    });
    expect(gzRes.headers['content-encoding']).toBe('gzip');
    expect(zlib.gunzipSync(gzRes.body).toString('utf8')).toBe(jsBody);

    const plainRes = await fetchRaw(`${url}/assets/app-abc.js`, {
      headers: { 'Accept-Encoding': 'identity' },
    });
    expect(plainRes.headers['content-encoding']).toBeUndefined();
    expect(plainRes.body.toString('utf8')).toBe(jsBody);

    const rangeRes = await fetchRaw(`${url}/assets/app-abc.js`, {
      headers: { 'Accept-Encoding': 'br', Range: 'bytes=0-10' },
    });
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers['content-encoding']).toBeUndefined();
    expect(rangeRes.body.toString('utf8')).toBe(jsBody.slice(0, 11));
  });

  it('compresses large GET JSON responses and skips small, POST, and Range requests', async () => {
    const bigPayload = { items: Array.from({ length: 80 }, (_, i) => ({ id: `id-${i}`, title: `Title ${i}` })) };
    const smallPayload = { ok: true };

    const app = express();
    app.use('/api', createJsonCompression());
    app.get('/api/big', (_req, res) => res.json(bigPayload));
    app.get('/api/small', (_req, res) => res.json(smallPayload));
    app.post('/api/big', (_req, res) => res.json(bigPayload));
    const { server, url } = await listenServer(app);
    servers.push(server);

    const brRes = await fetchRaw(`${url}/api/big`, { headers: { 'Accept-Encoding': 'gzip, br' } });
    expect(brRes.headers['content-encoding']).toBe('br');
    expect(brRes.headers['vary']).toBe('Accept-Encoding');
    expect(brRes.headers['content-type']).toContain('application/json');
    expect(JSON.parse(zlib.brotliDecompressSync(brRes.body).toString('utf8'))).toEqual(bigPayload);

    const gzRes = await fetchRaw(`${url}/api/big`, { headers: { 'Accept-Encoding': 'gzip' } });
    expect(gzRes.headers['content-encoding']).toBe('gzip');
    expect(JSON.parse(zlib.gunzipSync(gzRes.body).toString('utf8'))).toEqual(bigPayload);

    const smallRes = await fetchRaw(`${url}/api/small`, { headers: { 'Accept-Encoding': 'br' } });
    expect(smallRes.headers['content-encoding']).toBeUndefined();
    expect(JSON.parse(smallRes.body.toString('utf8'))).toEqual(smallPayload);

    const postRes = await fetchRaw(`${url}/api/big`, {
      method: 'POST',
      headers: { 'Accept-Encoding': 'br' },
    });
    expect(postRes.headers['content-encoding']).toBeUndefined();
    expect(JSON.parse(postRes.body.toString('utf8'))).toEqual(bigPayload);

    const rangeRes = await fetchRaw(`${url}/api/big`, {
      headers: { 'Accept-Encoding': 'br', Range: 'bytes=0-100' },
    });
    expect(rangeRes.headers['content-encoding']).toBeUndefined();
  });
});
