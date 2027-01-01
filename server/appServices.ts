import { listServices } from './config.js';
import type { ServerConfig } from './config.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { AniListClient } from './services/anilistClient.js';
import { AniListFinder } from './services/anilistFinder.js';
import { AniListHistory } from './services/anilistHistory.js';
import { AniListSignIn } from './services/anilistSignIn.js';
import { AnimeDiscover } from './services/animeDiscover.js';
import { AnimeCards } from './services/animeCards.js';
import { AnimeLibrary } from './services/animeLibrary.js';
import { AnimeFamily } from './services/animeFamily.js';
import { AnimeFollower } from './services/animeFollower.js';
import { AnimeIds } from './services/animeIds.js';
import { AnimeLinks } from './services/animeLinks.js';
import { AnimeMove } from './services/animeMove.js';
import { AnimeRecommendations } from './services/animeRecommendations.js';
import { AnimeSchedule } from './services/animeSchedule.js';
import { AnimeSeries } from './services/animeSeries.js';
import { AnimeFactsStore } from './store/animeFactsStore.js';
import { ArrClient } from './services/arrClient.js';
import { BazarrClient } from './services/bazarrClient.js';
import { DownloadRemover } from './services/downloadRemover.js';
import { ArrTitles } from './services/downloads/arrTitles.js';
import { DownloadManager } from './services/downloads/downloadManager.js';
import { DownloadOverviewReader } from './services/downloads/downloadOverview.js';
import { LibraryImporter } from './services/downloads/libraryImporter.js';
import { ProwlarrClient } from './services/downloads/prowlarrClient.js';
import { ReleaseSearch } from './services/downloads/releaseSearch.js';
import { SubtitleFollower } from './services/downloads/subtitleFollower.js';
import { TorrentInspector } from './services/downloads/torrentInspector.js';
import { UpcomingDownloads } from './services/downloads/upcomingDownloads.js';
import { createHostInfoReader } from './services/hostInfo.js';
import { ImportWatcher } from './services/importWatcher.js';
import { JellyfinClient } from './services/jellyfinClient.js';
import { LibraryManager } from './services/libraryManager.js';
import { MissingEpisodes } from './services/missingEpisodes.js';
import { QbitClient } from './services/qbitClient.js';
import { Rewatches } from './services/rewatches.js';
import { SeriesNumbers } from './services/seriesNumbers.js';
import { SeerrClient } from './services/seerrClient.js';
import { ServiceKeyLoader } from './services/serviceKeyLoader.js';
import { ServiceSetup } from './services/serviceSetup.js';
import { StorageSpace } from './services/storageSpace.js';
import { SubtitleGuard } from './services/subtitles/subtitleGuard.js';
import { PartyBoard } from './services/syncplay/partyBoard.js';
import { SystemService } from './services/systemService.js';
import { VpnService } from './services/vpnService.js';
import { WatchedSaves } from './services/watchedSaves.js';
import { WatchMarks } from './services/watchMarks.js';
import { AddedDateStore } from './store/addedDateStore.js';
import { AniListHistoryStore } from './store/anilistHistoryStore.js';
import { AnimeGenreStore } from './store/animeGenreStore.js';
import { ArtworkStore } from './store/artworkStore.js';
import { CatalogStore } from './store/catalogStore.js';
import { DownloadStore } from './store/downloadStore.js';
import { RewatchStore } from './store/rewatchStore.js';
import { ServerSettingsStore } from './store/serverSettingsStore.js';
import { ServiceSettingsStore } from './store/serviceSettingsStore.js';
import { SessionStore } from './store/sessionStore.js';
import { SubtitleFitStore } from './store/subtitleFitStore.js';
import { SubtitleVisibilityStore } from './store/subtitleVisibilityStore.js';
import { TitleFactsStore } from './store/titleFactsStore.js';
import { UserProfileStore } from './store/userProfileStore.js';
import { WaitingSaveStore } from './store/waitingSaveStore.js';

const DEFAULT_MIN_SEEDERS = 3;

function createArrUrls(config: ServerConfig) {
  return {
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
}

function createCoreClients(config: ServerConfig) {
  /** Everything that remembers answers of a service, which may be another one after a change. */
  const forgetServices: (() => void)[] = [];
  // An admin can change `config` while the server runs, so nothing may keep a copy of its values
  const serverSettings = new ServerSettingsStore(config.dataDir);
  const arrUrls = createArrUrls(config);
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
    () => forgetServices.forEach((forget) => forget()),
    async () => (await vpn.getStatus()) !== null
  );
  const seerr = new SeerrClient(() => config.seerrUrl, keyLoader);
  const animeIds = new AnimeIds(config.dataDir);
  const numbers = new SeriesNumbers(seerr, animeIds);
  const anilist = new AniListClient();
  const arr = new ArrClient(arrUrls, keyLoader, numbers);
  const space = new StorageSpace(() => config.storagePath, arrUrls, keyLoader);
  const system = new SystemService(
    { readSpace: () => space.read(), services: config },
    jellyfin,
    seerr,
    qbit,
    keyLoader,
    vpn
  );
  forgetServices.push(
    () => keyLoader.forget(),
    () => qbit.forgetLogin(),
    () => jellyfin.forget(),
    () => seerr.forget(),
    () => system.forget(),
    () => space.forget()
  );
  const getSubtitleLanguage = () => serverSettings.get().subtitleLanguage;
  const remover = new DownloadRemover(arrUrls, keyLoader, qbit, seerr, jellyfin);
  const importWatcher = new ImportWatcher(arrUrls, keyLoader, jellyfin);
  const bazarr = new BazarrClient(() => config.bazarrUrl, keyLoader, getSubtitleLanguage);
  const titles = new ArrTitles(arrUrls, keyLoader, seerr, numbers, getSubtitleLanguage);
  const prowlarr = new ProwlarrClient(() => config.prowlarrUrl, keyLoader);

  return {
    animeIds,
    numbers,
    forgetServices,
    serverSettings,
    jellyfin,
    keyLoader,
    qbit,
    vpn,
    services,
    seerr,
    anilist,
    arr,
    space,
    system,
    remover,
    importWatcher,
    bazarr,
    titles,
    prowlarr,
    getLibraryUses: () => serverSettings.get().libraries,
    getSubtitleLanguage,
  };
}

type CoreClients = ReturnType<typeof createCoreClients>;

/** What AniList says, where its entries are, and which of them are followed. */
function createAnimeStores({ dataDir }: ServerConfig, { seerr, titles, animeIds, numbers }: CoreClients) {
  const animeFacts = new AnimeFactsStore(dataDir);
  const findTmdbId = (tvdbId: number) => numbers.findTmdb(tvdbId, titles);
  const animeLinks = new AnimeLinks(dataDir, { ids: animeIds, facts: animeFacts, seerr, findTmdbId });
  const animeSeries = new AnimeSeries(animeIds, animeLinks, animeFacts);
  const animeFollower = new AnimeFollower(dataDir, {
    titles, ids: animeIds, series: animeSeries, facts: animeFacts,
  });
  const animeCards = new AnimeCards({ series: animeSeries, facts: animeFacts });
  const animeFamily = new AnimeFamily({ ids: animeIds, links: animeLinks, facts: animeFacts });
  return { animeCards, animeIds, animeFacts, animeFamily, animeLinks, animeSeries, animeFollower };
}

/** Which subtitles are hidden, and which of them fit the sound. */
function createSubtitleStores(config: ServerConfig, clients: CoreClients) {
  const subtitleVisibility = new SubtitleVisibilityStore(config.dataDir);
  const subtitleFits = new SubtitleFitStore(config.dataDir);
  const subtitleGuard = new SubtitleGuard({
    isOn: () => Boolean(config.bazarrUrl) && clients.serverSettings.get().checkSubtitles,
    bazarr: clients.bazarr,
    jellyfin: clients.jellyfin,
    keyLoader: clients.keyLoader,
    fits: subtitleFits,
  });
  clients.forgetServices.push(() => subtitleGuard.forget());
  const forgetSubtitles = (itemIds: string[]) => {
    subtitleVisibility.removeItems(itemIds);
    subtitleFits.removeItems(itemIds);
  };
  return { subtitleVisibility, subtitleFits, subtitleGuard, forgetSubtitles };
}

function createStoresAndTracking(config: ServerConfig, clients: CoreClients) {
  const sessions = new SessionStore(config.dataDir);
  const catalog = new CatalogStore(config.dataDir);
  const artwork = new ArtworkStore(config.dataDir);
  const addedDates = new AddedDateStore(config.dataDir);
  const anime = createAnimeStores(config, clients);
  const { animeIds } = anime;
  const animeGenres = new AnimeGenreStore(config.dataDir, animeIds, (keys) =>
    titleFacts.invalidate(keys)
  );
  const titleFacts: TitleFactsStore = new TitleFactsStore(config.dataDir, clients.seerr, (key) =>
    animeGenres.getMovies(key)
  );
  const subtitles = createSubtitleStores(config, clients);
  const profiles = new UserProfileStore(config.dataDir, config);
  const anilistHistoryStore = new AniListHistoryStore(config.dataDir);
  const anilistHistory: AniListHistory = new AniListHistory({
    anilist: clients.anilist,
    jellyfin: clients.jellyfin,
    profiles,
    store: anilistHistoryStore,
    getLibraryUses: clients.getLibraryUses,
    getKnownEpisodes: (tmdbId) => titleFacts.getEpisodes(tmdbId),
    getListedIds: (key) => animeIds.listEntries(key),
    placeCards: (item, episodes) => animeLibrary.place(item, episodes),
  });
  const missing = new MissingEpisodes(titleFacts, anilistHistory);
  const animeLibrary: AnimeLibrary = new AnimeLibrary({
    ids: animeIds, links: anime.animeLinks, family: anime.animeFamily, facts: anime.animeFacts, cards: anime.animeCards,
    history: anilistHistory, recommendations: new AnimeRecommendations(), getSources: () => clients.serverSettings.get(),
    getLeftTitles: (userId) => profiles.getLeftTitles(userId),
    getArtwork: (entryId) => artwork.getUrls('anime', entryId),
  });
  const rewatchStore = new RewatchStore(config.dataDir);
  const rewatches = new Rewatches({
    jellyfin: clients.jellyfin,
    anilist: clients.anilist,
    profiles,
    history: anilistHistory,
    store: rewatchStore,
  });
  const waitingSaves = new WaitingSaveStore(config.dataDir);
  const saves = new WatchedSaves({
    anilist: clients.anilist, profiles, history: anilistHistory, store: waitingSaves, rewatches: rewatchStore,
  });
  const marks = new WatchMarks({
    jellyfin: clients.jellyfin, profiles, saves, history: anilistHistory, rewatches,
  });
  const partyBoard = new PartyBoard();

  return {
    sessions,
    catalog,
    artwork,
    addedDates,
    ...anime,
    animeLibrary,
    animeGenres,
    titleFacts,
    ...subtitles,
    profiles,
    anilistHistoryStore,
    anilistHistory,
    missing,
    rewatchStore,
    rewatches,
    waitingSaves,
    saves,
    marks,
    partyBoard,
  };
}

type AppStores = ReturnType<typeof createStoresAndTracking>;

function createDownloadStack(config: ServerConfig, clients: CoreClients, stores: AppStores) {
  const { serverSettings, jellyfin, keyLoader, qbit, space, remover, importWatcher, bazarr, titles, prowlarr } = clients;
  const downloadStore = new DownloadStore(config.dataDir);
  const subtitleFollower = new SubtitleFollower(bazarr, () => void stores.subtitleGuard.sweep());
  const importer = new LibraryImporter(titles, qbit, stores.animeFollower);
  const upcoming = new UpcomingDownloads({ titles, importer, follower: stores.animeFollower });
  const downloads = new DownloadManager({
    store: downloadStore,
    titles,
    search: new ReleaseSearch(prowlarr, titles, (seriesId) => {
      downloadStore.temporarySeries.set(seriesId, Date.now());
      downloadStore.save();
    }),
    inspector: new TorrentInspector(prowlarr, qbit, downloadStore.ownerTag),
    importer,
    remover,
    qbit,
    getSubtitles: () => (config.bazarrUrl ? subtitleFollower : null),
    readSpace: () => space.read(),
    getQuality: () => serverSettings.get().quality,
    keepsSeeding: () => serverSettings.get().keepSeeding,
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
    onItemsReplaced: stores.forgetSubtitles,
  });
  return { downloads, upcoming };
}

export function createAppServices(config: ServerConfig) {
  const clients = createCoreClients(config);
  const stores = createStoresAndTracking(config, clients);
  const { downloads, upcoming } = createDownloadStack(config, clients, stores);
  const auth = createAuthMiddleware(stores.sessions, stores.profiles, clients.jellyfin);
  const readHost = createHostInfoReader(
    () => listServices(config),
    clients.jellyfin,
    clients.serverSettings
  );
  const overview = new DownloadOverviewReader(downloads, clients.titles, (target) =>
    stores.animeLibrary.readJoined(target)
  );
  const libraries = new LibraryManager(clients.jellyfin, clients.serverSettings);
  const animeDiscover = new AnimeDiscover(
    stores.animeIds,
    stores.animeLinks,
    (format) => stores.animeLibrary.usesAniList(format),
    stores.animeFamily
  );
  const anilistSignIn = new AniListSignIn({
    getClient: () => config,
    getChoice: () => clients.serverSettings.get(),
  });
  const animeMove = new AnimeMove({
    dataDir: config.dataDir, jellyfin: clients.jellyfin, ids: stores.animeIds, library: stores.animeLibrary,
    follower: stores.animeFollower, profiles: stores.profiles,
    getSources: () => clients.serverSettings.get(), getLibraryUses: clients.getLibraryUses,
  });
  const animeSchedule = new AnimeSchedule({
    ids: stores.animeIds, links: stores.animeLinks, series: stores.animeSeries, facts: stores.animeFacts,
    follower: stores.animeFollower, getSources: () => clients.serverSettings.get(),
  });
  const anilistFinder = new AniListFinder(clients.anilist, stores.animeIds);

  return {
    ...clients,
    ...stores,
    downloads,
    upcoming,
    auth,
    readHost,
    overview,
    libraries,
    animeDiscover,
    animeMove,
    animeSchedule,
    anilistSignIn,
    anilistFinder,
  };
}

export type AppServices = ReturnType<typeof createAppServices>;
