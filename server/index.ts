import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import express from 'express';
import { registerAppRoutes } from './appRoutes.js';
import { createAppServices } from './appServices.js';
import { createJsonCompression } from './middleware/compress.js';
import { listServices, loadConfig } from './config.js';
import type { ServerConfig } from './config.js';
import { ensureBody } from './middleware/requestSafety.js';
import { attachSyncplayBridge } from './services/syncplayBridge.js';
import { removeLeftovers } from './store/jsonFile.js';

export function createApp(config: ServerConfig) {
  const app = express();
  removeLeftovers(config.dataDir);
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });
  // Artwork of 6 MB is a third bigger as text
  app.use(express.json({ limit: '10mb' }));
  app.use(ensureBody);
  app.use(cookieParser());
  app.use('/api', createJsonCompression());

  const services = createAppServices(config);
  registerAppRoutes(app, config, services);

  return {
    app,
    sessions: services.sessions,
    profiles: services.profiles,
    partyBoard: services.partyBoard,
    importWatcher: services.importWatcher,
    downloads: services.downloads,
    keyLoader: services.keyLoader,
    subtitleGuard: services.subtitleGuard,
    animeFollower: services.animeFollower,
  };
}

/** Docker ends a container by force 10 seconds after it asked. */
const SHUTDOWN_MS = 5_000;
/** Windows has no SIGTERM. It sends these for Ctrl+C, Ctrl+Break and a closed window. */
const STOP_SIGNALS: NodeJS.Signals[] =
  process.platform === 'win32' ? ['SIGINT', 'SIGBREAK', 'SIGHUP'] : ['SIGTERM', 'SIGINT'];

/** Lets answers that are on their way finish. A video that is still open does not hold it up. */
export function shutDown(
  server: http.Server,
  cleanup: () => void,
  exit: () => void = () => process.exit(0),
  waitMs = SHUTDOWN_MS
): void {
  const timer = setTimeout(exit, waitMs);
  server.close(() => {
    clearTimeout(timer);
    exit();
  });
  server.closeIdleConnections();
  cleanup();
}

function registerShutdownHandlers(server: http.Server, cleanup: () => void): void {
  // Containers run this as the main process, which ignores stop signals unless they are handled
  let shuttingDown = false;
  for (const signal of STOP_SIGNALS) {
    process.once(signal, () => {
      if (shuttingDown) return;
      shuttingDown = true;
      shutDown(server, cleanup);
    });
  }
}

function startServer(): void {
  // A job in the background that fails must not take the whole server down
  process.on('unhandledRejection', (err) => console.error('[yotsuba-server] a job failed:', err));
  const config = loadConfig();
  const {
    app,
    sessions,
    profiles,
    partyBoard,
    importWatcher,
    downloads,
    keyLoader,
    subtitleGuard,
    animeFollower,
  } = createApp(config);
  const server = http.createServer(app);
  const closeSyncplay = attachSyncplayBridge(server, sessions, partyBoard, profiles, {
    configuredServer: () => config.syncplayServer,
    acceptsAnyCertificate: () => config.syncplayInsecureTls,
  });
  void keyLoader.ensureKeys();
  importWatcher.start();
  subtitleGuard.start();
  animeFollower.start();
  downloads.resume();
  server.listen(config.port, config.host, () => {
    console.log(`[yotsuba-server] listening on http://${config.host}:${config.port}`);
    console.log(`[yotsuba-server] Jellyfin upstream: ${config.jellyfinUrl}`);
    console.log(`[yotsuba-server] services in use: ${listServices(config).join(', ') || 'none'}`);
  });
  registerShutdownHandlers(server, () => {
    importWatcher.stop();
    subtitleGuard.stop();
    animeFollower.stop();
    downloads.stop();
    closeSyncplay();
  });
}

const isMain = Boolean(
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
);

if (isMain) startServer();
