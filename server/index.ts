import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import { loadConfig, ServerConfig } from './config.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { createAuthRoutes } from './routes/authRoutes.js';
import { createHealthRoutes } from './routes/healthRoutes.js';
import { createLibraryRoutes } from './routes/libraryRoutes.js';
import { createPlaybackRoutes } from './routes/playbackRoutes.js';
import { createUserRoutes } from './routes/userRoutes.js';
import { JellyfinClient } from './services/jellyfinClient.js';
import { CatalogStore } from './store/catalogStore.js';
import { SessionStore } from './store/sessionStore.js';
import { UserProfileStore } from './store/userProfileStore.js';

export function createApp(config: ServerConfig) {
  const app = express();
  app.use(express.json({ limit: '8mb' }));
  app.use(cookieParser());

  const jellyfin = new JellyfinClient(config.jellyfinUrl);
  const sessions = new SessionStore(config.dataDir);
  const catalog = new CatalogStore(config.dataDir);
  const profiles = new UserProfileStore(config.dataDir, {
    syncplayServer: config.syncplayServer,
    syncplayRoom: config.syncplayRoom,
    defaultMpvPath: config.defaultMpvPath,
    defaultSyncplayPath: config.defaultSyncplayPath,
  });
  const { requireAuth, requireAdmin } = createAuthMiddleware(sessions);

  app.use('/api/health', createHealthRoutes(jellyfin));
  app.use('/api/auth', createAuthRoutes({ jellyfin, sessions, profiles }));
  app.use('/api/users', createUserRoutes({ jellyfin, profiles, requireAuth, requireAdmin }));
  app.use('/api/library', createLibraryRoutes({ jellyfin, catalog, requireAuth, requireAdmin }));
  app.use('/api/playback', createPlaybackRoutes({ jellyfin, profiles, requireAuth }));

  // Serve production frontend bundle if present
  const distDir = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return app;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]).endsWith('index.ts') ||
  (process.argv[1] && path.resolve(process.argv[1]).endsWith('index.js'));

if (isMain) {
  const config = loadConfig();
  const app = createApp(config);
  app.listen(config.port, config.host, () => {
    console.log(`[mieru-server] listening on http://${config.host}:${config.port}`);
    console.log(`[mieru-server] Jellyfin upstream: ${config.jellyfinUrl}`);
  });
}
