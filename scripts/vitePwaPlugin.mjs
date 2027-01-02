import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SHELL_FILES = [
  'index.html',
  'manifest.webmanifest',
  'favicon.svg',
  'favicon-32x32.png',
  'icon-192.png',
  'icon-512.png',
  'icon-maskable-512.png',
  'apple-touch-icon.png',
];

const COMPRESSIBLE_RE = /\.(js|css|html|svg|webmanifest|json|wasm)$/i;
const ASSET_FILE_RE = /\.(js|css)$/i;
const MIN_COMPRESS_BYTES = 1024;
const MAX_EXTRA_ASSETS = 24;

export function buildServiceWorkerSource({ buildHash, shellUrls, assetUrls }) {
  const hashJson = JSON.stringify(String(buildHash));
  const shellJson = JSON.stringify(shellUrls);
  const assetsJson = JSON.stringify(assetUrls);

  return `/* Yotsuba Clover service worker (build ${buildHash}) */
const BUILD_HASH = ${hashJson};
const SHELL_CACHE = 'yotsuba-shell-' + BUILD_HASH;
const ASSETS_CACHE = 'yotsuba-assets-v1';
const FONTS_CACHE = 'yotsuba-fonts-v1';
const MAX_EXTRA_ASSETS = ${MAX_EXTRA_ASSETS};
const SHELL_URLS = ${shellJson};
const ASSET_URLS = ${assetsJson};
const SHELL_URL_SET = new Set(SHELL_URLS);
const ASSET_URL_SET = new Set(ASSET_URLS);
const RELOAD_URLS = new Set(['/', '/index.html', '/manifest.webmanifest']);

function shouldBypassPath(pathname) {
  return (
    pathname.startsWith('/api/') ||
    pathname === '/connect-anilist' ||
    pathname === '/sw.js'
  );
}

async function cacheMissingAssets(cache) {
  for (const url of ASSET_URLS) {
    const existing = await cache.match(url);
    if (existing) continue;
    const res = await fetch(url);
    if (res.ok) await cache.put(url, res);
  }
}

async function pruneOldAssets(cache) {
  const keys = await cache.keys();
  const stale = keys.filter((req) => !ASSET_URL_SET.has(new URL(req.url).pathname));
  if (stale.length <= MAX_EXTRA_ASSETS) return;
  const toDelete = stale.slice(0, stale.length - MAX_EXTRA_ASSETS);
  await Promise.all(toDelete.map((req) => cache.delete(req)));
}

async function cacheFirst(cacheName, request, storeOpaque) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  const res = await fetch(request);
  if (res.ok || (storeOpaque && res.type === 'opaque')) {
    await cache.put(request, res.clone());
  }
  return res;
}

async function staleWhileRevalidate(cacheName, request) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const refresh = fetch(request)
    .then((res) => {
      if (res.ok || res.type === 'opaque') {
        return cache.put(request, res.clone()).then(() => res);
      }
      return res;
    })
    .catch(() => cached);
  return cached || refresh;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const shellCache = await caches.open(SHELL_CACHE);
      await Promise.all(
        SHELL_URLS.map((url) =>
          shellCache.add(RELOAD_URLS.has(url) ? new Request(url, { cache: 'reload' }) : url)
        )
      );
      const assetsCache = await caches.open(ASSETS_CACHE);
      await cacheMissingAssets(assetsCache);
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith('yotsuba-shell-') && name !== SHELL_CACHE)
          .map((name) => caches.delete(name))
      );
      const assetsCache = await caches.open(ASSETS_CACHE);
      await pruneOldAssets(assetsCache);
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('range')) return;

  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  if (url.origin === 'https://fonts.gstatic.com') {
    event.respondWith(cacheFirst(FONTS_CACHE, request, true));
    return;
  }
  if (url.origin === 'https://fonts.googleapis.com') {
    event.respondWith(staleWhileRevalidate(FONTS_CACHE, request));
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (shouldBypassPath(url.pathname)) return;

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(cacheFirst(ASSETS_CACHE, request, false));
    return;
  }
  if (request.mode === 'navigate') {
    event.respondWith(
      caches.open(SHELL_CACHE).then((cache) =>
        cache.match('/index.html').then((cached) => cached || fetch(request))
      )
    );
    return;
  }
  if (SHELL_URL_SET.has(url.pathname)) {
    event.respondWith(
      caches.open(SHELL_CACHE).then((cache) =>
        cache.match(url.pathname).then((cached) => cached || fetch(request))
      )
    );
  }
});
`;
}

function listFilesInDirs(outDir) {
  const files = [];
  for (const dir of [outDir, path.join(outDir, 'assets')]) {
    if (!fs.existsSync(dir)) continue;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isFile()) files.push(path.join(dir, entry.name));
    }
  }
  return files;
}

export function compressBuiltFiles(outDir) {
  for (const filePath of listFilesInDirs(outDir)) {
    if (filePath.endsWith('.br') || filePath.endsWith('.gz')) continue;
    if (!COMPRESSIBLE_RE.test(filePath)) continue;
    const raw = fs.readFileSync(filePath);
    if (raw.length < MIN_COMPRESS_BYTES) continue;

    const br = zlib.brotliCompressSync(raw, {
      params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 },
    });
    if (br.length < raw.length) fs.writeFileSync(`${filePath}.br`, br);

    const gz = zlib.gzipSync(raw, { level: 9 });
    if (gz.length < raw.length) fs.writeFileSync(`${filePath}.gz`, gz);
  }
}

function collectBuildEntries(outDir) {
  const shellUrls = ['/'];
  for (const file of SHELL_FILES) {
    if (fs.existsSync(path.join(outDir, file))) shellUrls.push(`/${file}`);
  }
  const assetsDir = path.join(outDir, 'assets');
  const assetUrls = fs.existsSync(assetsDir)
    ? fs
        .readdirSync(assetsDir)
        .filter((name) => ASSET_FILE_RE.test(name))
        .sort()
        .map((name) => `/assets/${name}`)
    : [];
  const indexPath = path.join(outDir, 'index.html');
  const indexContent = fs.existsSync(indexPath) ? fs.readFileSync(indexPath, 'utf8') : '';
  const buildHash = crypto
    .createHash('sha256')
    .update(assetUrls.join('\n'))
    .update('\n')
    .update(indexContent)
    .digest('hex')
    .slice(0, 12);
  return { buildHash, shellUrls, assetUrls };
}

export function vitePwaPlugin() {
  let outDir = '';
  return {
    name: 'yotsuba-pwa',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      if (!outDir || !fs.existsSync(outDir)) return;
      const entries = collectBuildEntries(outDir);
      fs.writeFileSync(path.join(outDir, 'sw.js'), buildServiceWorkerSource(entries), 'utf8');
      compressBuiltFiles(outDir);
    },
  };
}
