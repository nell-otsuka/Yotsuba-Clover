import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import express from 'express';
import { listServices, loadConfig, ServerConfig } from './config.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { ensureBody, handleRequestError, unknownApiRoute } from './middleware/requestSafety.js';
import { createAniListRoutes } from './routes/anilistRoutes.js';
import { createAuthRoutes } from './routes/authRoutes.js';
import { createDiscoverRoutes } from './routes/discoverRoutes.js';
import { createDownloadsRoutes } from './routes/downloadsRoutes.js';
import { createHealthRoutes } from './routes/healthRoutes.js';
import { createLibraryRoutes } from './routes/libraryRoutes.js';
import { createPlaybackRoutes } from './routes/playbackRoutes.js';
import { createScheduleRoutes } from './routes/scheduleRoutes.js';
import { createSettingsRoutes } from './routes/settingsRoutes.js';
import { createSubtitlesRoutes } from './routes/subtitlesRoutes.js';
import { createSystemRoutes } from './routes/systemRoutes.js';
import { createUserRoutes } from './routes/userRoutes.js';
import { createWatchPartyRoutes } from './routes/watchPartyRoutes.js';
import { AniListClient } from './services/anilistClient.js';
import { AnimeDiscover } from './services/animeDiscover.js';
import { AniListFinder } from './services/anilistFinder.js';
import { AnimeIds } from './services/animeIds.js';
import { MissingEpisodes } from './services/missingEpisodes.js';
import { Rewatches } from './services/rewatches.js';
import { WatchMarks } from './services/watchMarks.js';
import { AniListHistory } from './services/anilistHistory.js';
import { AniListSignIn } from './services/anilistSignIn.js';
import { ArrClient } from './services/arrClient.js';
import { BazarrClient } from './services/bazarrClient.js';
import { DownloadRemover } from './services/downloadRemover.js';
import { ArrTitles } from './services/downloads/arrTitles.js';
import { DownloadManager } from './services/downloads/downloadManager.js';
import { DownloadOverviewReader } from './services/downloads/downloadOverview.js';
import { LibraryManager } from './services/libraryManager.js';
import { LibraryImporter } from './services/downloads/libraryImporter.js';
import { ProwlarrClient } from './services/downloads/prowlarrClient.js';
import { ReleaseSearch } from './services/downloads/releaseSearch.js';
import { SubtitleFollower } from './services/downloads/subtitleFollower.js';
import { StorageSpace } from './services/storageSpace.js';
import { SubtitleGuard } from './services/subtitles/subtitleGuard.js';
import { TorrentInspector } from './services/downloads/torrentInspector.js';
import { createHostInfoReader } from './services/hostInfo.js';
import { ImportWatcher } from './services/importWatcher.js';
import { JellyfinClient } from './services/jellyfinClient.js';
import { QbitClient } from './services/qbitClient.js';
import { SeerrClient } from './services/seerrClient.js';
import { ServiceKeyLoader } from './services/serviceKeyLoader.js';
import { ServiceSetup } from './services/serviceSetup.js';
import { attachSyncplayBridge } from './services/syncplayBridge.js';
import { PartyBoard } from './services/syncplay/partyBoard.js';
import { SystemService } from './services/systemService.js';
import { VpnService } from './services/vpnService.js';
import { removeLeftovers } from './store/jsonFile.js';
import { AddedDateStore } from './store/addedDateStore.js';
import { RewatchStore } from './store/rewatchStore.js';
import { AniListHistoryStore } from './store/anilistHistoryStore.js';
import { AnimeGenreStore } from './store/animeGenreStore.js';
import { ArtworkStore } from './store/artworkStore.js';
import { CatalogStore } from './store/catalogStore.js';
import { DownloadStore } from './store/downloadStore.js';
import { ServerSettingsStore } from './store/serverSettingsStore.js';
import { ServiceSettingsStore } from './store/serviceSettingsStore.js';
import { SessionStore } from './store/sessionStore.js';
import { SubtitleFitStore } from './store/subtitleFitStore.js';
import { TitleFactsStore } from './store/titleFactsStore.js';
import { SubtitleVisibilityStore } from './store/subtitleVisibilityStore.js';
import { UserProfileStore } from './store/userProfileStore.js';

const DEFAULT_MIN_SEEDERS = 3;

export function createApp(config: ServerConfig) {
  const app = express();
  removeLeftovers(config.dataDir);
  app.use(express.json({ limit: '8mb' }));
  app.use(ensureBody);
  app.use(cookieParser());

  // An admin can change `config` while the server runs, so nothing may keep a copy of its values
  const serverSettings = new ServerSettingsStore(config.dataDir);
  const arrUrls = {
    get sonarr() {
      return config.sonarrUrl;
    },
    get radarr() {
      return config.radarrUrl;
    },
    get prowlarr() {
      return config.prowlarrUrl;
    },
  };
  const jellyfin = new JellyfinClient(() => config.jellyfinUrl);
  const keyLoader = new ServiceKeyLoader(
    config.homeserverRoot,
    config.dockerComposeProject,
    (service) => service === 'jellyfin' || listServices(config).includes(service),
    () => config.apiKeys
  );
  const qbit = new QbitClient(
    () => config.qbitUrl,
    () => config.qbitLogin
  );
  const vpn = new VpnService(config);
  const services = new ServiceSetup(
    config,
    new ServiceSettingsStore(config.dataDir),
    keyLoader,
    () => {
      keyLoader.forget();
      qbit.forgetLogin();
    },
    async () => (await vpn.getStatus()) !== null
  );
  const seerr = new SeerrClient(() => config.seerrUrl, keyLoader);
  const anilist = new AniListClient();
  const arr = new ArrClient(arrUrls, keyLoader);
  const space = new StorageSpace(() => config.storagePath, arrUrls, keyLoader);
  const system = new SystemService(
    {
      readSpace: () => space.read(),
      services: config,
    },
    jellyfin,
    seerr,
    qbit,
    keyLoader,
    vpn
  );

  const keepsSeeding = () => serverSettings.get().keepSeeding;
  const getLibraryUses = () => serverSettings.get().libraries;
  const getSubtitleLanguage = () => serverSettings.get().subtitleLanguage;
  const remover = new DownloadRemover(arrUrls, keyLoader, qbit, seerr, jellyfin);
  const importWatcher = new ImportWatcher(
    arrUrls,
    keyLoader,
    jellyfin
  );

  const bazarr = new BazarrClient(() => config.bazarrUrl, keyLoader, getSubtitleLanguage);
  const titles = new ArrTitles(arrUrls, keyLoader, seerr, getSubtitleLanguage);
  const prowlarr = new ProwlarrClient(() => config.prowlarrUrl, keyLoader);
  const downloadStore = new DownloadStore(config.dataDir);
  const subtitleFollower = new SubtitleFollower(bazarr, () => void subtitleGuard.sweep());
  const downloads = new DownloadManager({
    store: downloadStore,
    titles,
    search: new ReleaseSearch(prowlarr, titles, (seriesId) => {
      downloadStore.temporarySeries.set(seriesId, Date.now());
      downloadStore.save();
    }),
    inspector: new TorrentInspector(prowlarr, qbit, downloadStore.ownerTag),
    importer: new LibraryImporter(titles, qbit),
    remover,
    qbit,
    getSubtitles: () => (config.bazarrUrl ? subtitleFollower : null),
    readSpace: () => space.read(),
    getQuality: () => serverSettings.get().quality,
    keepsSeeding,
    getMinSeeders: async () =>
      (await prowlarr.getConfiguredMinSeeders().catch(() => null)) ?? DEFAULT_MIN_SEEDERS,
    refreshLibrary: async () => {
      await jellyfin.refreshLibrary(keyLoader.getKeys().jellyfin);
      await importWatcher.acknowledge();
    },
    waitForLibrary: async (query, signal) => {
      await jellyfin.waitForImportedMedia(keyLoader.getKeys().jellyfin, query, signal);
    },
    getMovieSnapshot: (tmdbId) =>
      jellyfin.getMovieMediaSnapshot(keyLoader.getKeys().jellyfin, tmdbId),
    getReplacedItemIds: (query) =>
      jellyfin.getMediaItemIds(keyLoader.getKeys().jellyfin, query),
    onItemsReplaced: (itemIds) => {
      subtitleVisibility.removeItems(itemIds);
    },
  });
  remover.setActiveDownloadChecker((target) => downloads.hasOtherDownloads(target));

  const sessions = new SessionStore(config.dataDir);
  const catalog = new CatalogStore(config.dataDir);
  const artwork = new ArtworkStore(config.dataDir);
  const addedDates = new AddedDateStore(config.dataDir);
  const animeIds = new AnimeIds(config.dataDir);
  const animeGenres = new AnimeGenreStore(config.dataDir, animeIds);
  const titleFacts = new TitleFactsStore(config.dataDir, seerr, (key) =>
    animeGenres.getMovies(key)
  );
  const subtitleVisibility = new SubtitleVisibilityStore(config.dataDir);
  const subtitleFits = new SubtitleFitStore(config.dataDir);
  const subtitleGuard = new SubtitleGuard({
    isOn: () => Boolean(config.bazarrUrl) && serverSettings.get().checkSubtitles,
    bazarr,
    jellyfin,
    keyLoader,
    fits: subtitleFits,
  });
  const profiles = new UserProfileStore(config.dataDir, config);
  const anilistHistoryStore = new AniListHistoryStore(config.dataDir);
  const anilistHistory = new AniListHistory({
    anilist,
    jellyfin,
    profiles,
    store: anilistHistoryStore,
    getLibraryUses,
    getKnownEpisodes: (tmdbId) => titleFacts.getEpisodes(tmdbId),
    getListedIds: (key) => animeIds.listEntries(key),
  });
  const missing = new MissingEpisodes(titleFacts, anilistHistory);
  const rewatchStore = new RewatchStore(config.dataDir);
  const rewatches = new Rewatches({
    jellyfin,
    anilist,
    profiles,
    history: anilistHistory,
    store: rewatchStore,
  });
  const marks = new WatchMarks({ jellyfin, profiles, anilist, history: anilistHistory, rewatches });
  const partyBoard = new PartyBoard();
  const { requireAuth, requireAdmin, requireAdminOrMod } = createAuthMiddleware(
    sessions,
    profiles,
    jellyfin
  );

  app.use('/api/health', createHealthRoutes(jellyfin));
  app.use('/api/auth', createAuthRoutes({
      jellyfin,
      sessions,
      profiles,
      keyLoader,
      setup: { services, isDone: () => serverSettings.get().setupDone },
      readHost: createHostInfoReader(() => listServices(config), jellyfin, serverSettings),
    }));
  app.use(
    '/api/users',
    createUserRoutes({
      jellyfin,
      sessions,
      profiles,
      anilistHistory: anilistHistoryStore,
      rewatches: rewatchStore,
      keyLoader,
      requireAuth,
      requireAdmin,
      requireAdminOrMod,
    })
  );
  app.use(
    '/api/library',
    createLibraryRoutes({
      arr,
      jellyfin,
      catalog,
      artwork,
      addedDates,
      facts: titleFacts,
      history: anilistHistory,
      rewatches,
      marks,
      profiles,
      missing,
      sessions,
      seerr,
      animeIds,
      genres: animeGenres,
      canDiscover: ({ userId, isAdmin }) => profiles.getRole(userId, isAdmin) !== 'member',
      keyLoader,
      getLibraryUses,
      isReplacementActive: (mediaType, tmdbId) => downloads.isReplacing(mediaType, tmdbId),
      requireAuth,
      requireAdmin,
    })
  );
  app.use(
    '/api/playback',
    createPlaybackRoutes({
      jellyfin,
      rewatches,
      missing,
      sessions,
      subtitleVisibility,
      subtitleFits,
      keyLoader,
      getSubtitleLanguage,
      requireAuth,
    })
  );
  app.use(
    '/api/subtitles',
    createSubtitlesRoutes({
      bazarr,
      titles,
      jellyfin,
      subtitleVisibility,
      subtitleFits,
      subtitleGuard,
      requireAdmin,
    })
  );
  app.use(
    '/api/discover',
    createDiscoverRoutes({
      seerr,
      anime: new AnimeDiscover(seerr, animeIds),
      history: anilistHistory,
      jellyfin,
      catalog,
      getLibraryUses,
      requireAdminOrMod,
    })
  );
  app.use(
    '/api/downloads',
    createDownloadsRoutes({
      manager: downloads,
      overview: new DownloadOverviewReader(downloads, titles),
      remover,
      titles,
      bazarr,
      catalog,
      artwork,
      addedDates,
      subtitleVisibility,
      getMediaItemIds: (query) => jellyfin.getMediaItemIds(keyLoader.getKeys().jellyfin, query),
      preserveMovieAddedAt: async (tmdbId) => {
        const info = await jellyfin.getMovieAddedInfo(keyLoader.getKeys().jellyfin, tmdbId);
        if (info) addedDates.preserve('movie', tmdbId, info.dateCreated, info.jellyfinId);
      },
      seerr,
      requireAdmin,
      requireAdminOrMod,
    })
  );
  app.use('/api/schedule', createScheduleRoutes({ arr, requireAuth }));
  app.use('/api/watch-parties', createWatchPartyRoutes({ board: partyBoard, requireAuth }));
  app.use(
    '/api/settings',
    createSettingsRoutes({
      settings: serverSettings,
      services,
      jellyfin,
      libraries: new LibraryManager(jellyfin, serverSettings),
      titles,
      bazarr,
      getOpenSubtitlesApiKey: () => config.openSubtitlesApiKey,
      requireAuth,
      requireAdmin,
    })
  );
  app.use(
    '/api/system',
    createSystemRoutes({ system, vpn, jellyfin, arr, seerr, facts: titleFacts, requireAdmin, requireAdminOrMod })
  );
  app.use(
    '/api/anilist',
    createAniListRoutes({
      anilist,
      profiles,
      history: anilistHistory,
      rewatches,
      sessions,
      signIn: new AniListSignIn({
        getClient: () => config,
        getChoice: () => serverSettings.get(),
      }),
      finder: new AniListFinder(anilist, animeIds),
      requireAuth,
      getClientId: () => config.anilistClientId,
    })
  );

  app.use('/api', unknownApiRoute);

  // Serve production frontend bundle if present
  const distDir = path.resolve(import.meta.dirname, '..', 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.use(handleRequestError);

  return { app, sessions, profiles, partyBoard, importWatcher, downloads, keyLoader, subtitleGuard };
}

const isMain = Boolean(
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
);

if (isMain) {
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
  } = createApp(config);
  const server = http.createServer(app);
  attachSyncplayBridge(server, sessions, partyBoard, profiles, {
    configuredServer: () => config.syncplayServer,
    acceptsAnyCertificate: () => config.syncplayInsecureTls,
  });
  void keyLoader.ensureKeys();
  importWatcher.start();
  subtitleGuard.start();
  downloads.resume();
  server.listen(config.port, config.host, () => {
    console.log(`[yotsuba-server] listening on http://${config.host}:${config.port}`);
    console.log(`[yotsuba-server] Jellyfin upstream: ${config.jellyfinUrl}`);
    console.log(`[yotsuba-server] services in use: ${listServices(config).join(', ') || 'none'}`);
  });

  // Containers run this as the main process, which ignores stop signals unless they are handled
  let shuttingDown = false;
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      if (shuttingDown) return;
      shuttingDown = true;
      importWatcher.stop();
      subtitleGuard.stop();
      const forceTimer = setTimeout(() => process.exit(1), 10_000);
      forceTimer.unref();
      server.close(() => {
        clearTimeout(forceTimer);
        process.exit(0);
      });
    });
  }
}
