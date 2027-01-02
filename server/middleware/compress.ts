import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type { RequestHandler } from 'express';

export type ContentEncoding = 'br' | 'gzip';

const MIN_JSON_BYTES = 1024;
const ONE_DAY_CACHE = 'public, max-age=86400';
const IMMUTABLE_CACHE = 'public, max-age=31536000, immutable';

function parseEncodingQuality(part: string): { name: string; q: number } {
  const [rawName, ...params] = part.split(';');
  const name = rawName.trim().toLowerCase();
  let q = 1;
  for (const param of params) {
    const [key, val] = param.split('=');
    if (key?.trim().toLowerCase() === 'q') {
      const parsed = Number(val?.trim());
      if (Number.isFinite(parsed)) q = parsed;
    }
  }
  return { name, q };
}

export function pickEncoding(acceptEncoding: string | undefined): ContentEncoding | null {
  if (!acceptEncoding) return null;
  let brAllowed = false;
  let gzipAllowed = false;
  for (const part of acceptEncoding.split(',')) {
    const { name, q } = parseEncodingQuality(part);
    if (q <= 0) continue;
    if (name === 'br') brAllowed = true;
    else if (name === 'gzip') gzipAllowed = true;
  }
  if (brAllowed) return 'br';
  if (gzipAllowed) return 'gzip';
  return null;
}

export function staticCacheControl(relPath: string): string {
  const normalized = relPath.replaceAll('\\', '/').replace(/^\/+/, '');
  if (normalized.startsWith('assets/')) return IMMUTABLE_CACHE;
  if (normalized === '' || normalized === 'index.html' || normalized === 'sw.js') {
    return 'no-cache';
  }
  return ONE_DAY_CACHE;
}

export function findCompressedStaticFile(
  distDir: string,
  relPath: string,
  encoding: ContentEncoding
): { rawPath: string; compressedPath: string } | null {
  if (relPath.includes('\0') || relPath.includes('..')) return null;
  const resolvedDist = path.resolve(distDir);
  const rawPath = path.resolve(resolvedDist, relPath);
  if (!rawPath.startsWith(resolvedDist + path.sep)) return null;
  const compressedPath = `${rawPath}.${encoding === 'br' ? 'br' : 'gz'}`;
  try {
    return fs.statSync(compressedPath).isFile() ? { rawPath, compressedPath } : null;
  } catch {
    return null;
  }
}

export function createStaticCompression(distDir: string): RequestHandler {
  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (req.path.startsWith('/api/') || req.headers.range) return next();
    const encoding = pickEncoding(req.headers['accept-encoding']);
    if (!encoding) return next();

    const rel = req.path === '/' ? 'index.html' : req.path.replace(/^\/+/, '');
    const match = findCompressedStaticFile(distDir, rel, encoding);
    if (!match) return next();

    res.setHeader('Content-Encoding', encoding);
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('Cache-Control', staticCacheControl(rel));
    res.type(path.extname(match.rawPath));
    res.sendFile(match.compressedPath);
  };
}

function compressBuffer(
  raw: Buffer,
  encoding: ContentEncoding,
  done: (err: Error | null, result: Buffer) => void
): void {
  if (encoding === 'br') {
    zlib.brotliCompress(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } }, done);
    return;
  }
  zlib.gzip(raw, { level: 6 }, done);
}

export function createJsonCompression(): RequestHandler {
  return (req, res, next) => {
    if (req.method !== 'GET' || req.headers.range) return next();
    const encoding = pickEncoding(req.headers['accept-encoding']);
    if (!encoding) return next();

    const origJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      if (res.headersSent || res.getHeader('Content-Encoding')) {
        return origJson(body);
      }
      let raw: Buffer;
      try {
        const text = JSON.stringify(body);
        if (text === undefined) return origJson(body);
        raw = Buffer.from(text, 'utf8');
      } catch {
        return origJson(body);
      }
      if (raw.length < MIN_JSON_BYTES) return origJson(body);

      compressBuffer(raw, encoding, (err, compressed) => {
        if (err || compressed.length >= raw.length) {
          origJson(body);
          return;
        }
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Encoding', encoding);
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Length', String(compressed.length));
        res.send(compressed);
      });
      return res;
    }) as typeof res.json;
    next();
  };
}
