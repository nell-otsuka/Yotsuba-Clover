import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { Express, Request, Response } from 'express';
import type { AppServices } from './appServices.js';
import type { ServerConfig } from './config.js';
import {
  createStaticCompression,
  findCompressedStaticFile,
  pickEncoding,
  staticCacheControl,
} from './middleware/compress.js';
import { handleRequestError, unknownApiRoute } from './middleware/requestSafety.js';
import { createAniListRoutes } from './routes/anilistRoutes.js';
import { createAnimeRoutes } from './routes/animeRoutes.js';
import { createAuthRoutes } from './routes/authRoutes.js';
import { createDiscoverRoutes } from './routes/discoverRoutes.js';
import { createDownloadsRoutes } from './routes/downloadsRoutes.js';
import { createHealthRoutes, createWatchPartyRoutes } from './routes/healthRoutes.js';
import { createLibraryRoutes } from './routes/libraryRoutes.js';
import { createPlaybackRoutes } from './routes/playbackRoutes.js';
import { createScheduleRoutes } from './routes/scheduleRoutes.js';
import { createSettingsRoutes } from './routes/settingsRoutes.js';
import { createSubtitlesRoutes } from './routes/subtitlesRoutes.js';
import { createSystemRoutes } from './routes/systemRoutes.js';
import { createUserRoutes } from './routes/userRoutes.js';

function registerCoreRoutes(app: Express, s: AppServices): void {
  const { requireAuth, requireAdmin, requireAdminOrMod } = s.auth;
  const { jellyfin, sessions, profiles, keyLoader, services, serverSettings, readHost } = s;
  const { anilistHistoryStore: anilistHistory, rewatchStore: rewatches, waitingSaves, arr, partyBoard } = s;
  const setup = { services, isDone: () => serverSettings.get().setupDone };
  app.use('/api/health', createHealthRoutes(jellyfin));
  app.use('/api/auth', createAuthRoutes({ jellyfin, sessions, profiles, keyLoader, setup, readHost }));
  app.use(
    '/api/users',
    createUserRoutes({
      jellyfin, sessions, profiles, anilistHistory, rewatches, waitingSaves, keyLoader,
      requireAuth, requireAdmin, requireAdminOrMod,
    })
  );
  app.use('/api/schedule', createScheduleRoutes({ arr, animeSchedule: s.animeSchedule, requireAuth }));
  app.use('/api/watch-parties', createWatchPartyRoutes({ board: partyBoard, requireAuth }));
}

function registerMediaRoutes(app: Express, s: AppServices): void {
  const { requireAuth, requireAdmin, requireAdminOrMod } = s.auth;
  const { arr, jellyfin, catalog, artwork, addedDates, titleFacts: facts, anilistHistory: history } = s;
  const { rewatches, marks, profiles, missing, sessions, seerr, animeIds, animeGenres: genres } = s;
  const { keyLoader, getLibraryUses, downloads, subtitleVisibility, subtitleFits, getSubtitleLanguage } = s;
  const { bazarr, titles, subtitleGuard } = s;
  const { animeLibrary: ownAnime, animeLinks: links, animeSeries, animeDiscover: anime } = s;
  app.use(
    '/api/library',
    createLibraryRoutes({
      arr, jellyfin, catalog, artwork, addedDates, facts, history, rewatches, marks, profiles,
      missing, sessions, seerr, animeIds, anime: ownAnime, links, genres, keyLoader, getLibraryUses, requireAuth, requireAdmin,
      canDiscover: ({ userId, isAdmin }) => profiles.getRole(userId, isAdmin) !== 'member',
      isReplacementActive: (mediaType, tmdbId) => downloads.isReplacing(mediaType, tmdbId),
    })
  );
  app.use(
    '/api/playback',
    createPlaybackRoutes({
      readCards: (userId) => ownAnime.createStateReader(userId, (id) => s.titleFacts.getEpisodes(id)),
      jellyfin, rewatches, missing, sessions, subtitleVisibility, subtitleFits,
      keyLoader, getSubtitleLanguage, requireAuth,
    })
  );
  app.use(
    '/api/subtitles',
    createSubtitlesRoutes({ bazarr, titles, jellyfin, subtitleVisibility, subtitleFits, subtitleGuard, requireAdmin })
  );
  app.use('/api/anime', createAnimeRoutes({
    jellyfin, animeIds, animeSeries, links, library: ownAnime, seerr, getLibraryUses, requireAuth, requireAdmin,
  }));
  app.use(
    '/api/discover',
    createDiscoverRoutes({
      seerr, anime, animeIds, history, library: ownAnime, jellyfin, catalog, getLibraryUses, requireAdminOrMod,
    })
  );
}

function registerAdminAndIntegrationRoutes(app: Express, config: ServerConfig, s: AppServices): void {
  const { requireAuth, requireAdmin, requireAdminOrMod } = s.auth;
  const { downloads: manager, upcoming, overview, remover, titles, bazarr, catalog, artwork, addedDates } = s;
  const { forgetSubtitles, jellyfin, keyLoader, seerr, serverSettings: settings, services } = s;
  const { libraries, system, vpn, arr, titleFacts: facts, anilist, profiles } = s;
  const { anilistHistory: history, rewatches, saves, sessions, anilistSignIn: signIn, anilistFinder: finder } = s;
  app.use(
    '/api/downloads',
    createDownloadsRoutes({
      manager, upcoming, overview, remover, titles, catalog, artwork, addedDates, forgetSubtitles, seerr,
      requireAdmin, requireAdminOrMod,
      getMediaItemIds: (query) => jellyfin.getMediaItemIds(keyLoader.getKeys().jellyfin, query),
      preserveMovieAddedAt: async (tmdbId) => {
        const info = await jellyfin.getMovieAddedInfo(keyLoader.getKeys().jellyfin, tmdbId);
        if (info) addedDates.preserve('movie', tmdbId, info.dateCreated, info.jellyfinId);
      },
    })
  );
  app.use(
    '/api/settings',
    createSettingsRoutes({
      settings, services, jellyfin, libraries, titles, bazarr, requireAuth, requireAdmin,
      prepareAnime: s.animeMove.prepare,
      getOpenSubtitlesApiKey: () => config.openSubtitlesApiKey,
    })
  );
  app.use('/api/system', createSystemRoutes({ system, vpn, jellyfin, arr, seerr, facts, requireAdmin, requireAdminOrMod }));
  app.use(
    '/api/anilist',
    createAniListRoutes({
      anilist, profiles, history, rewatches, saves, sessions, signIn, finder, requireAuth,
      getClientId: () => config.anilistClientId,
    })
  );
}

function sendSpaIndex(req: Request, res: Response, distDir: string): void {
  res.setHeader('Cache-Control', 'no-cache');
  const encoding = pickEncoding(req.headers['accept-encoding']);
  if (encoding) {
    const match = findCompressedStaticFile(distDir, 'index.html', encoding);
    if (match) {
      res.setHeader('Content-Encoding', encoding);
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.sendFile(match.compressedPath);
      return;
    }
  }
  res.sendFile(path.join(distDir, 'index.html'));
}

function registerStaticBundle(app: Express): void {
  // Serve production frontend bundle if present
  const distDir = path.resolve(import.meta.dirname, '..', 'dist');
  if (!fs.existsSync(distDir)) return;
  app.use(createStaticCompression(distDir));
  app.use(
    express.static(distDir, {
      setHeaders: (res, filePath) => {
        const rel = path.relative(distDir, filePath).replaceAll('\\', '/');
        res.setHeader('Cache-Control', staticCacheControl(rel));
      },
    })
  );
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
    sendSpaIndex(req, res, distDir);
  });
}

export function registerAppRoutes(app: Express, config: ServerConfig, services: AppServices): void {
  registerCoreRoutes(app, services);
  registerMediaRoutes(app, services);
  registerAdminAndIntegrationRoutes(app, config, services);
  app.use('/api', unknownApiRoute);
  registerStaticBundle(app);
  app.use(handleRequestError);
}
