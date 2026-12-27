import dns from 'node:dns';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { RequestHandler, Response, Router } from 'express';
import { AuthenticatedRequest, SESSION_COOKIE } from '../middleware/auth.js';
import {
  JellyfinClient,
  JellyfinError,
  JellyfinItemDto,
  resolveWatchThresholds,
  WatchThresholds,
} from '../services/jellyfinClient.js';
import type { ArrClient } from '../services/arrClient.js';
import { ArtworkOption, findTitleArtwork, searchArtwork } from '../services/artworkFinder.js';
import {
  resolveReleaseStatus,
  SeerrClient,
  TmdbDetailDto,
  usualRuntime,
} from '../services/seerrClient.js';
import { classifySpecials, hasStandaloneSpecials } from '../services/specialsClassifier.js';
import type { AnimeIds } from '../services/animeIds.js';
import { AnimeGenreStore, withAnimeGenres } from '../store/animeGenreStore.js';
import { findJoined, withJoined } from '../services/joinedSeasons.js';
import { RelatedTitles } from '../services/relatedTitles.js';
import { TrailerFinder } from '../services/trailers.js';
import type { AniListHistory } from '../services/anilistHistory.js';
import type { LibraryTitle } from '../services/anilistLibraryMatch.js';
import { loadLibraries } from '../services/libraryLoader.js';
import type { LibraryUse } from '../services/mediaLibraries.js';
import { episodeKey, MissingEpisode, MissingEpisodes } from '../services/missingEpisodes.js';
import type { Rewatches } from '../services/rewatches.js';
import type { ServiceKeyLoader } from '../services/serviceKeyLoader.js';
import {
  progressPercent,
  RewatchView,
  readSavedWatchState,
  titleWatchState,
} from '../services/watchState.js';
import type { MarkChoice, WatchMarks } from '../services/watchMarks.js';
import { mergeCast } from '../services/castList.js';
import { sumBytes, toGB } from '../services/seriesSize.js';
import {
  ArtworkMediaType,
  ArtworkSlot,
  ArtworkStore,
  normalizeArtworkContentType,
} from '../store/artworkStore.js';
import type { AddedDateEntry, AddedDateMediaType, AddedDateStore } from '../store/addedDateStore.js';
import {
  CatalogMediaEntry,
  catalogMediaType,
  CatalogStore,
  tmdbMediaKey,
} from '../store/catalogStore.js';
import { findNewSeason, findUpcoming, TitleFacts, TitleFactsStore } from '../store/titleFactsStore.js';
import type { SessionStore } from '../store/sessionStore.js';
import type { UserProfileStore } from '../store/userProfileStore.js';
import type { CastMemberDto, CategoryTab } from '../types.js';

interface LibraryRoutesDeps {
  jellyfin: JellyfinClient;
  catalog: CatalogStore;
  artwork?: ArtworkStore;
  addedDates?: AddedDateStore;
  facts?: TitleFactsStore;
  history?: AniListHistory;
  rewatches?: Rewatches;
  marks?: WatchMarks;
  profiles?: Pick<UserProfileStore, 'getLeftTitles' | 'leaveTitle'>;
  missing?: MissingEpisodes;
  sessions?: SessionStore;
  seerr: SeerrClient;
  animeIds?: AnimeIds;
  genres?: AnimeGenreStore;
  arr?: ArrClient;
  /** Whether someone can open titles that are not in the library. */
  canDiscover?: (session: { userId: string; isAdmin: boolean }) => boolean;
  keyLoader?: ServiceKeyLoader;
  /** What an admin chose for the libraries, by their id. */
  getLibraryUses?: () => Record<string, LibraryUse>;
  isReplacementActive?: (mediaType: AddedDateMediaType, tmdbId: number) => boolean;
  requireAuth: RequestHandler;
  requireAdmin: RequestHandler;
}

/** Artwork options with the list of sources to filter by. */
function withProviders(images: ArtworkOption[]) {
  return { images, providers: [...new Set(images.map((image) => image.provider))] };
}

/** How long the library waits for new facts before it shows what it has. */
const FACTS_WAIT_MS = 1500;
const MAX_REMOTE_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_UPLOAD_IMAGE_BYTES = 6 * 1024 * 1024;
const MAX_IMAGE_REDIRECTS = 3;
const REMOTE_IMAGE_TIMEOUT_MS = 15_000;
const CATALOG_PRUNE_GRACE_MS = 5 * 60_000;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const PROVIDER_TAG_RE = /\s*\[(?:tmdb|imdb|tvdb)id-[^\]]+\]\s*/gi;

class UnsafeRemoteUrlError extends Error {}
class ArtworkTooBigError extends Error {}

function normalizeHostLiteral(host: string): string {
  return host.trim().replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
}

function expandIpv6Words(ip: string): number[] | null {
  let addr = ip.toLowerCase();
  const zoneIdx = addr.indexOf('%');
  if (zoneIdx !== -1) addr = addr.slice(0, zoneIdx);

  const lastColon = addr.lastIndexOf(':');
  const tail = lastColon !== -1 ? addr.slice(lastColon + 1) : '';
  if (tail.includes('.')) {
    const octets = tail.split('.').map(Number);
    if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return null;
    }
    const w1 = ((octets[0] << 8) | octets[1]).toString(16);
    const w2 = ((octets[2] << 8) | octets[3]).toString(16);
    addr = `${addr.slice(0, lastColon + 1)}${w1}:${w2}`;
  }

  const halves = addr.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  if (halves.length === 1 && left.length !== 8) return null;
  const missing = 8 - left.length - right.length;
  if (missing < 0) return null;
  const full = [...left, ...Array<string>(missing).fill('0'), ...right];
  const words = full.map((part) => Number.parseInt(part, 16));
  if (words.length !== 8 || words.some((w) => !Number.isInteger(w) || w < 0 || w > 0xffff)) {
    return null;
  }
  return words;
}

function isBlockedIpv4Octets(a: number, b: number, c: number): boolean {
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 169 && b === 254) return true; // Link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // Private 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return true; // IETF protocol assignments
  if (a === 192 && b === 168) return true; // Private 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking 198.18.0.0/15
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

/** Returns true if an IP literal targets private, loopback, link-local, CGNAT, metadata, unspecified, multicast, or IPv4-mapped IPv6 ranges. */
export function isBlockedRemoteImageIp(ip: string): boolean {
  const withoutZone = ip.trim().split('%')[0];
  const family = net.isIP(withoutZone);
  if (family === 4) {
    const octets = withoutZone.split('.').map(Number);
    return isBlockedIpv4Octets(octets[0], octets[1], octets[2]);
  }
  if (family === 6) {
    const words = expandIpv6Words(withoutZone);
    if (!words) return true;
    // Unspecified :: or loopback ::1
    const allZeroPrefix = words.slice(0, 7).every((w) => w === 0);
    if (allZeroPrefix && (words[7] === 0 || words[7] === 1)) return true;
    // IPv4-mapped (::ffff:0:0/96)
    const zeroToFive = words.slice(0, 5).every((w) => w === 0);
    if (zeroToFive && words[5] === 0xffff) return true;
    // IPv4-compatible (::/96)
    if (zeroToFive && words[5] === 0) {
      return isBlockedIpv4Octets((words[6] >> 8) & 0xff, words[6] & 0xff, (words[7] >> 8) & 0xff);
    }
    // NAT64 well-known prefix (64:ff9b::/96)
    if (
      words[0] === 0x0064 &&
      words[1] === 0xff9b &&
      words[2] === 0 &&
      words[3] === 0 &&
      words[4] === 0 &&
      words[5] === 0
    ) {
      return isBlockedIpv4Octets((words[6] >> 8) & 0xff, words[6] & 0xff, (words[7] >> 8) & 0xff);
    }
    // 6to4 (2002::/16)
    if (words[0] === 0x2002) {
      return isBlockedIpv4Octets((words[1] >> 8) & 0xff, words[1] & 0xff, (words[2] >> 8) & 0xff);
    }
    if ((words[0] & 0xfe00) === 0xfc00) return true; // Unique local fc00::/7
    if ((words[0] & 0xffc0) === 0xfe80) return true; // Link-local fe80::/10
    if ((words[0] & 0xffc0) === 0xfec0) return true; // Site-local fec0::/10
    if ((words[0] & 0xff00) === 0xff00) return true; // Multicast ff00::/8
    return false;
  }
  return true;
}

function isBlockedRemoteImageHost(host: string): boolean {
  return (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === 'metadata.google.internal' ||
    host === 'metadata.goog'
  );
}

function validateRemoteImageUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new UnsafeRemoteUrlError('Invalid remote artwork URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new UnsafeRemoteUrlError('Remote artwork URL must use HTTP or HTTPS');
  }
  const host = normalizeHostLiteral(parsed.hostname);
  if (isBlockedRemoteImageHost(host)) {
    throw new UnsafeRemoteUrlError('Remote artwork host is not allowed');
  }

  const hostWithoutZone = host.split('%')[0];
  if (net.isIP(hostWithoutZone) !== 0 && isBlockedRemoteImageIp(hostWithoutZone)) {
    throw new UnsafeRemoteUrlError('Remote artwork address is not allowed');
  }
  return parsed;
}

type DnsAllLookup = (
  hostname: string,
  options: dns.LookupAllOptions,
  callback: (err: NodeJS.ErrnoException | null, addresses: dns.LookupAddress[]) => void
) => void;

/** Connect-time DNS lookup that resolves all records and rejects any blocked address. */
export function createSafeImageLookup(resolve: DnsAllLookup = dns.lookup): net.LookupFunction {
  return (hostname, options, callback) => {
    const host = normalizeHostLiteral(hostname);
    if (isBlockedRemoteImageHost(host)) {
      callback(new UnsafeRemoteUrlError('Remote artwork host is not allowed'), '', 4);
      return;
    }
    const lookupOpts: dns.LookupAllOptions = {
      ...(options.family ? { family: options.family } : {}),
      ...(options.hints ? { hints: options.hints } : {}),
      all: true,
      verbatim: true,
    };
    resolve(host, lookupOpts, (err, addresses) => {
      if (err) {
        callback(err, '', 4);
        return;
      }
      const list = Array.isArray(addresses) ? addresses : [];
      if (list.length === 0) {
        callback(new Error('Could not resolve remote artwork host'), '', 4);
        return;
      }
      if (list.some((entry) => isBlockedRemoteImageIp(entry.address))) {
        callback(new UnsafeRemoteUrlError('Remote artwork address is not allowed'), '', 4);
        return;
      }
      if (options.all) {
        callback(null, list);
        return;
      }
      callback(null, list[0].address, list[0].family);
    });
  };
}

function requestImageHop(parsed: URL, signal: AbortSignal): Promise<http.IncomingMessage> {
  const isHttps = parsed.protocol === 'https:';
  const transport = isHttps ? https : http;
  const host = normalizeHostLiteral(parsed.hostname);
  const hostWithoutZone = host.split('%')[0];
  const port = parsed.port ? Number(parsed.port) : isHttps ? 443 : 80;

  return new Promise<http.IncomingMessage>((resolve, reject) => {
    const req = transport.request(
      {
        hostname: hostWithoutZone,
        port,
        path: `${parsed.pathname}${parsed.search}`,
        method: 'GET',
        headers: { Host: parsed.host },
        agent: false,
        lookup: createSafeImageLookup(),
        signal,
        ...(isHttps && net.isIP(hostWithoutZone) === 0 ? { servername: hostWithoutZone } : {}),
      },
      (res) => resolve(res)
    );
    req.on('error', reject);
    req.end();
  });
}

async function readImageResponse(
  res: http.IncomingMessage
): Promise<{ buffer: Buffer; contentType: string }> {
  const status = res.statusCode ?? 0;
  if (status < 200 || status >= 300) {
    res.destroy();
    throw new Error(`Could not download image (${status})`);
  }
  const rawType = res.headers['content-type'];
  const contentType = normalizeArtworkContentType(typeof rawType === 'string' ? rawType : '');
  if (!contentType) {
    res.destroy();
    throw new Error('Remote artwork is not a PNG, JPEG, or WebP image');
  }

  const contentLengthHeader = res.headers['content-length'];
  if (typeof contentLengthHeader === 'string' && contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > MAX_REMOTE_IMAGE_BYTES) {
      res.destroy();
      throw new ArtworkTooBigError('Remote artwork exceeds maximum allowed size');
    }
  }

  return new Promise<{ buffer: Buffer; contentType: string }>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      res.destroy();
      reject(err);
    };

    res.on('data', (chunk: Buffer | string) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (buf.length === 0) return;
      total += buf.length;
      if (total > MAX_REMOTE_IMAGE_BYTES) {
        fail(new ArtworkTooBigError('Remote artwork exceeds maximum allowed size'));
        return;
      }
      chunks.push(buf);
    });
    res.on('error', (err) => fail(err instanceof Error ? err : new Error('Image stream failed')));
    res.on('aborted', () => fail(new Error('Remote artwork download was interrupted')));
    res.on('close', () => {
      if (!settled && !res.complete) {
        fail(new Error('Remote artwork download was interrupted'));
      }
    });
    res.on('end', () => {
      if (settled) return;
      settled = true;
      if (total === 0) {
        reject(new Error('Remote artwork file is empty'));
        return;
      }
      resolve({ buffer: Buffer.concat(chunks, total), contentType });
    });
  });
}

/**
 * Strips Radarr/Sonarr folder provider tags (e.g. "Title (2024) [tmdbid-12345]")
 * that Jellyfin briefly exposes as item.Name before TMDB metadata finishes scanning.
 */
export function cleanJellyfinTitle(name: string): string {
  if (!PROVIDER_TAG_RE.test(name)) return name;
  PROVIDER_TAG_RE.lastIndex = 0;
  const withoutTag = name.replace(PROVIDER_TAG_RE, ' ').trim();
  const withoutFolderYear = withoutTag.replace(/\s*\(\d{4}\)$/, '').trim();
  return withoutFolderYear || withoutTag || name;
}

export async function fetchImageBuffer(
  url: string
): Promise<{ buffer: Buffer; contentType: string }> {
  const signal = AbortSignal.timeout(REMOTE_IMAGE_TIMEOUT_MS);
  let currentUrl = url;
  let res: http.IncomingMessage | null = null;

  for (let hop = 0; hop <= MAX_IMAGE_REDIRECTS; hop++) {
    const parsed = validateRemoteImageUrl(currentUrl);
    const attempt = await requestImageHop(parsed, signal);
    const status = attempt.statusCode ?? 0;

    if (REDIRECT_STATUSES.has(status)) {
      attempt.destroy();
      const rawLocation = attempt.headers.location;
      const location = Array.isArray(rawLocation) ? rawLocation[0] : rawLocation;
      if (!location) {
        throw new Error(`Could not download image (${status})`);
      }
      if (hop >= MAX_IMAGE_REDIRECTS) {
        throw new UnsafeRemoteUrlError('Too many redirects while downloading remote artwork');
      }
      currentUrl = new URL(location, parsed).toString();
      continue;
    }

    res = attempt;
    break;
  }

  if (!res) throw new UnsafeRemoteUrlError('Too many redirects while downloading remote artwork');
  return readImageResponse(res);
}

function parseDataUrlImage(dataUrl: string): { buffer: Buffer; contentType: string } | null {
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,(.+)$/);
  if (!match) return null;
  const contentType = normalizeArtworkContentType(match[1]);
  if (!contentType) return null;
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0 || buffer.length > MAX_UPLOAD_IMAGE_BYTES) return null;
  return { buffer, contentType };
}

const TICKS_PER_MINUTE = 600_000_000;

/** A series with all of its episodes, to find it on AniList without any files. */
function toWholeTitle(key: string, detail: TmdbDetailDto): LibraryTitle {
  return {
    id: key,
    key,
    name: detail.title,
    year: Number(detail.year) || undefined,
    airDate: detail.releaseDate || undefined,
    isMovie: false,
    isWhole: !detail.incomplete,
    episodes: detail.episodes
      .filter((ep) => ep.season > 0)
      .map(({ season, number, airDate }) => ({
        itemId: '',
        season,
        number,
        lastNumber: number,
        airDate: airDate || undefined,
      }))
      .sort((a, b) => a.season - b.season || a.number - b.number),
  };
}

export function mapJellyfinItem(
  item: JellyfinItemDto,
  isAnime: boolean,
  episodesBySeries: Map<string, JellyfinItemDto[]>,
  watchThresholds?: WatchThresholds,
  rewatch?: RewatchView,
  missing?: MissingEpisode[]
) {
  const isMovie = item.Type === 'Movie';
  const category: CategoryTab = isAnime ? 'anime' : isMovie ? 'movies' : 'tv';
  const format: CatalogMediaEntry['format'] = isAnime
    ? isMovie
      ? 'anime-movie'
      : 'anime-series'
    : isMovie
      ? 'movie'
      : 'tv';

  const tmdbId = Number(item.ProviderIds?.Tmdb || 0);
  const runtimeMin = item.RunTimeTicks
    ? Math.max(1, Math.round(item.RunTimeTicks / TICKS_PER_MINUTE))
    : 0;

  const primarySource = item.MediaSources?.[0];
  const sizeGB = primarySource?.Size
    ? Number((primarySource.Size / 1024 ** 3).toFixed(1))
    : undefined;

  const watchState = titleWatchState(
    item,
    episodesBySeries.get(item.Id) || [],
    watchThresholds,
    rewatch,
    missing
  );

  const primaryTag = item.ImageTags?.Primary;
  const backdropTag = item.BackdropImageTags?.[0];
  const poster = primaryTag
    ? `/api/library/image/${encodeURIComponent(item.Id)}/Primary?w=500&tag=${encodeURIComponent(primaryTag)}`
    : '';
  const backdrop = backdropTag
    ? `/api/library/image/${encodeURIComponent(item.Id)}/Backdrop?w=1280&tag=${encodeURIComponent(backdropTag)}`
    : poster;

  const cast: CastMemberDto[] = mergeCast(
    (item.People || [])
      .filter((p) => p.Type === 'Actor' || !p.Type)
      .map((p) => ({
        personId: p.Id,
        name: p.Name,
        character: p.Role || '',
        profile:
          p.Id && p.PrimaryImageTag
            ? `/api/library/image/${encodeURIComponent(p.Id)}/Primary?w=200&tag=${encodeURIComponent(p.PrimaryImageTag)}`
            : null,
      }))
  );

  const releaseDate = item.PremiereDate?.slice(0, 10) || '';
  const mediaType = item.Type === 'Movie' ? 'movie' : 'tv';

  const studios = Array.from(
    new Set((item.Studios || []).map((s) => s.Name?.trim() || '').filter(Boolean))
  );

  return {
    id: `jf-${item.Id}`,
    jellyfinId: item.Id,
    tmdbId,
    category,
    format,
    title: cleanJellyfinTitle(item.Name),
    originalTitle: item.OriginalTitle,
    year: String(item.ProductionYear || releaseDate.slice(0, 4) || ''),
    releaseDate,
    addedAt: item.DateCreated || '',
    rating: Number((item.CommunityRating || 0).toFixed(1)),
    poster,
    backdrop,
    overview: item.Overview || '',
    genres: item.Genres || [],
    runtimeMin,
    installedEpisodes: item.Type === 'Series' ? item.RecursiveItemCount : undefined,
    releaseStatus: resolveReleaseStatus(item.Status, releaseDate, mediaType),
    studio: studios[0] || '',
    studios: studios.length > 0 ? studios : undefined,
    libraryStatus: 'ready' as const,
    inWatchlist: true,
    sizeGB,
    ...watchState,
    cast,
  };
}

/** Puts the facts of the whole title on a list item, so every view shows the same ones. */
function withFacts<T extends { runtimeMin: number; year: string; genres: string[] }>(
  item: T,
  facts: TitleFacts | undefined
): T & Partial<TitleFacts> {
  if (!facts) return item;
  // The app loads the episodes of a title when it is opened, in another form
  const { refreshedAt: _, latestSeason: __, episodes: ___, ...known } = facts;
  const shown = Object.fromEntries(Object.entries(known).filter(([, value]) => value !== undefined));
  return {
    ...item,
    ...shown,
    // The installed files know their own length best
    runtimeMin: item.runtimeMin || facts.runtimeMin || 0,
    year: facts.releaseDate?.slice(0, 4) || item.year,
    genres: facts.genres?.length ? facts.genres : item.genres,
  };
}

function mapCatalogEntry(entry: CatalogMediaEntry, artwork?: ArtworkStore) {
  const mediaType: ArtworkMediaType =
    entry.format === 'movie' || entry.format === 'anime-movie' ? 'movie' : 'tv';
  const custom = artwork && entry.tmdbId > 0 ? artwork.getUrls(mediaType, entry.tmdbId) : null;
  return {
    ...entry,
    poster: custom?.poster || entry.poster,
    backdrop: custom?.backdrop || entry.backdrop || custom?.poster || entry.poster,
    ...(custom && custom.artworkBytes > 0 ? { artworkBytes: custom.artworkBytes } : {}),
    libraryStatus: 'saved' as const,
    inWatchlist: true,
    cast: [],
  };
}

export function createLibraryRoutes({
  arr,
  jellyfin,
  catalog,
  artwork,
  addedDates,
  facts,
  history,
  rewatches,
  marks,
  profiles,
  missing,
  sessions,
  seerr,
  animeIds,
  genres,
  canDiscover,
  keyLoader,
  getLibraryUses,
  isReplacementActive,
  requireAuth,
  requireAdmin,
}: LibraryRoutesDeps): Router {
  const router = Router();
  const trailers = new TrailerFinder(seerr);
  const related = animeIds && new RelatedTitles(seerr, animeIds);
  const syncingArtwork = new Set<string>();
  const inFlightAddedDates = new Set<string>();

  const sendJellyfinError = (
    req: AuthenticatedRequest,
    res: Response,
    err: unknown,
    fallback: string
  ) => {
    if (err instanceof JellyfinError) {
      if (err.status === 401) {
        if (req.session?.sessionId) {
          try {
            sessions?.revoke(req.session.sessionId);
          } catch {
            // Still send 401 even if session revocation fails to persist
          }
        }
        res.clearCookie(SESSION_COOKIE, { path: '/' });
        res.status(401).json({ error: 'Not authenticated' });
        return;
      }
      if (err.status === 403 || err.status === 404) {
        res.status(err.status).json({ error: err.message });
        return;
      }
    }
    const message = err instanceof Error ? err.message : fallback;
    res.status(502).json({ error: message });
  };

  /** Changes a rewatch and answers with where the title stands then. */
  /** Changes what was seen of a title, and answers with how it is then. */
  const changeSeen = async (
    req: AuthenticatedRequest,
    res: Response,
    failure: string,
    change: (itemId: string) => Promise<boolean | object | null>
  ) => {
    const { userId, jellyfinToken } = req.session!;
    const itemId = String(req.params.jellyfinId);
    try {
      const changed = await change(itemId);
      if (!changed) {
        res.status(400).json({ error: 'Nothing of this is installed' });
        return;
      }
      const thresholds = await resolveWatchThresholds(jellyfin, keyLoader, jellyfinToken);
      res.json({
        ...(typeof changed === 'object' ? changed : {}),
        saved: await readSavedWatchState(
          jellyfin,
          userId,
          jellyfinToken,
          itemId,
          thresholds,
          rewatches,
          missing
        ),
      });
    } catch (err) {
      sendJellyfinError(req, res, err, failure);
    }
  };

  const syncAddedDateToJellyfin = (
    jellyfinId: string,
    mediaType: AddedDateMediaType,
    tmdbId: number,
    entry: AddedDateEntry
  ) => {
    if (!addedDates || !jellyfinId || tmdbId <= 0) return;
    if (entry.sourceJellyfinId && jellyfinId === entry.sourceJellyfinId) return;
    if (isReplacementActive?.(mediaType, tmdbId)) return;
    const apiKey = keyLoader?.getKeys().jellyfin || '';
    if (!apiKey) return;
    const syncKey = `${mediaType}:${tmdbId}:${jellyfinId}`;
    if (inFlightAddedDates.has(syncKey)) return;
    inFlightAddedDates.add(syncKey);
    void jellyfin
      .setItemDateCreated(apiKey, jellyfinId, entry.addedAt)
      .then((ok) => {
        if (!ok) return;
        const current = addedDates.getEntry(mediaType, tmdbId);
        if (
          current &&
          (!current.sourceJellyfinId || current.sourceJellyfinId !== jellyfinId) &&
          !isReplacementActive?.(mediaType, tmdbId)
        ) {
          addedDates.remove(mediaType, tmdbId);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        inFlightAddedDates.delete(syncKey);
      });
  };

  const syncCustomArtworkToJellyfin = (
    token: string,
    jellyfinId: string,
    mediaType: ArtworkMediaType,
    tmdbId: number
  ) => {
    if (!artwork || !jellyfinId || tmdbId <= 0) return;
    for (const slot of ['Primary', 'Backdrop'] as ArtworkSlot[]) {
      const file = artwork.readFile(mediaType, tmdbId, slot);
      if (!file || file.syncedJellyfinId === jellyfinId) continue;
      const syncKey = `${jellyfinId}:${slot}:${file.updatedAt}`;
      if (syncingArtwork.has(syncKey)) continue;
      syncingArtwork.add(syncKey);
      void fs.promises
        .readFile(file.filePath)
        .then((buf) =>
          jellyfin.uploadItemImage(token, jellyfinId, slot, buf.toString('base64'), file.contentType)
        )
        .then(() => {
          const current = artwork.readFile(mediaType, tmdbId, slot);
          if (current && current.updatedAt === file.updatedAt) {
            artwork.markSynced(mediaType, tmdbId, slot, jellyfinId);
          }
        })
        .catch(() => undefined)
        .finally(() => {
          syncingArtwork.delete(syncKey);
        });
    }
  };

  // Serve persistent custom artwork stored in Yotsuba
  router.get('/custom-artwork/:mediaType/:tmdbId/:imageType', requireAuth, (req, res) => {
    if (!artwork) {
      res.status(404).end();
      return;
    }
    const mediaType: ArtworkMediaType | null =
      req.params.mediaType === 'movie'
        ? 'movie'
        : req.params.mediaType === 'tv'
          ? 'tv'
          : null;
    const tmdbId = Number(req.params.tmdbId);
    const slot: ArtworkSlot | null =
      req.params.imageType === 'Backdrop'
        ? 'Backdrop'
        : req.params.imageType === 'Primary'
          ? 'Primary'
          : null;
    if (!mediaType || !slot || !Number.isFinite(tmdbId) || tmdbId <= 0) {
      res.status(400).end();
      return;
    }
    const file = artwork.readFile(mediaType, tmdbId, slot);
    if (!file) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(file.filePath);
  });

  // Image proxy to Jellyfin (supports Primary, Backdrop, Thumb)
  router.get('/image/:itemId/:imageType', requireAuth, async (req, res) => {
    const maxWidth = Math.min(1920, Math.max(120, Number(req.query.w) || 800));
    try {
      const upstream = await jellyfin.fetchItemImage(
        String(req.params.itemId),
        String(req.params.imageType),
        maxWidth
      );
      if (!upstream.ok) {
        void upstream.body?.cancel().catch(() => {});
        res.status(upstream.status >= 500 ? 502 : 404).end();
        return;
      }
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(Buffer.from(await upstream.arrayBuffer()));
    } catch {
      res.status(502).end();
    }
  });

  // Unified live library: merges real Jellyfin libraries + shared Not Installed catalog
  router.get('/', requireAuth, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    try {
      const [libraries, watchThresholds] = await Promise.all([
        loadLibraries(jellyfin, session, getLibraryUses?.()),
        resolveWatchThresholds(jellyfin, keyLoader, session.jellyfinToken),
      ]);

      const allCatalog = catalog.list();
      const catalogByTmdb = new Map<string, CatalogMediaEntry>();
      for (const entry of allCatalog) {
        if (entry.tmdbId > 0) {
          catalogByTmdb.set(tmdbMediaKey(catalogMediaType(entry.format), entry.tmdbId), entry);
        }
      }

      const installedItems = [];
      const installedTmdbKeys = new Set<string>();
      const seasonsByItem = new Map<string, Set<number>>();
      const installedSpecialSeries = new Map<string, JellyfinItemDto[]>();

      const filled = await history?.fill(session, libraries);
      const running = rewatches?.fill(session, libraries, filled?.titles ?? []);
      for (const { library, items: jfItems, episodesBySeries } of libraries) {
        for (const jfItem of jfItems) {
          const item = mapJellyfinItem(
            jfItem,
            library.use === 'anime',
            episodesBySeries,
            watchThresholds,
            running?.get(jfItem.Id),
            missing?.list(session.userId, jfItem, episodesBySeries.get(jfItem.Id) ?? [])
          );
          if (jfItem.Type === 'Series') {
            const own = episodesBySeries.get(jfItem.Id) || [];
            item.sizeGB = toGB(sumBytes(own));
            seasonsByItem.set(
              item.id,
              new Set(own.map((ep) => ep.ParentIndexNumber ?? 1).filter((s) => s > 0))
            );
            if (own.some((ep) => (ep.ParentIndexNumber ?? 1) === 0)) {
              installedSpecialSeries.set(item.id, own);
            }
          }
          if (addedDates && item.tmdbId > 0) {
            const mediaType: AddedDateMediaType = jfItem.Type === 'Movie' ? 'movie' : 'tv';
            const preservedEntry = addedDates.getEntry(mediaType, item.tmdbId);
            if (preservedEntry) {
              item.addedAt = preservedEntry.addedAt;
              if (item.jellyfinId) {
                syncAddedDateToJellyfin(item.jellyfinId, mediaType, item.tmdbId, preservedEntry);
              }
            }
          }
          const mediaType: ArtworkMediaType = jfItem.Type === 'Movie' ? 'movie' : 'tv';
          if (!item.poster && item.tmdbId > 0) {
            const saved = catalogByTmdb.get(tmdbMediaKey(mediaType, item.tmdbId));
            if (saved?.poster) {
              item.poster = saved.poster;
              if (!item.backdrop) item.backdrop = saved.backdrop || saved.poster;
            }
          }
          if (artwork && item.tmdbId > 0) {
            const custom = artwork.getUrls(mediaType, item.tmdbId);
            if (custom.poster) item.poster = custom.poster;
            if (custom.backdrop) item.backdrop = custom.backdrop;
            if (custom.artworkBytes > 0) {
              (item as { artworkBytes?: number }).artworkBytes = custom.artworkBytes;
              if (session.isAdmin) {
                syncCustomArtworkToJellyfin(session.jellyfinToken, item.jellyfinId, mediaType, item.tmdbId);
              }
            }
          }
          installedItems.push({ ...item, libraryId: library.id });
          if (item.tmdbId > 0) {
            installedTmdbKeys.add(tmdbMediaKey(mediaType, item.tmdbId));
          }
        }
      }

      // Prune catalog entries that are now installed in Jellyfin without wiping ArtworkStore files
      const nowMs = Date.now();
      const rawCatalog: CatalogMediaEntry[] = [];
      for (const entry of allCatalog) {
        if (
          entry.tmdbId > 0 &&
          installedTmdbKeys.has(tmdbMediaKey(catalogMediaType(entry.format), entry.tmdbId))
        ) {
          const addedMs = Date.parse(entry.addedAt || '');
          const keptMs = Date.parse(entry.keptAt || '');
          const recentMs = Math.max(
            Number.isFinite(addedMs) ? addedMs : 0,
            Number.isFinite(keptMs) ? keptMs : 0
          );
          if (recentMs > 0 && nowMs - recentMs < CATALOG_PRUNE_GRACE_MS) {
            // Omit while Jellyfin finishes its post-delete scan without deleting the catalog record
            continue;
          }
          catalog.remove(entry.id);
          continue;
        }
        rawCatalog.push(entry);
      }

      const refOf = (item: { format: CatalogMediaEntry['format']; tmdbId: number }) => ({
        mediaType: catalogMediaType(item.format),
        tmdbId: item.tmdbId,
      });
      const listed = [...installedItems, ...rawCatalog.map((entry) => mapCatalogEntry(entry, artwork))];
      const keyOf = (item: Parameters<typeof refOf>[0]) =>
        `${catalogMediaType(item.format)}:${item.tmdbId}`;
      const anime = listed.filter((item) => item.category === 'anime' && item.tmdbId > 0);
      // Populate anime movie hints first so titleFacts computes hasSpecials with them
      await genres?.refresh(
        anime.map((item) => ({ ...item, key: keyOf(item) })),
        FACTS_WAIT_MS
      );
      await facts?.refresh(listed.map(refOf), FACTS_WAIT_MS);

      const leftTitles = profiles?.getLeftTitles(session.userId) ?? {};
      const isLeft = ({ id, lastPlayedAt }: { id: string; lastPlayedAt?: string }) => {
        const leftAt = leftTitles[id.replace(/^jf-/, '')];
        return Boolean(leftAt) && !(Date.parse(lastPlayedAt || '') > Date.parse(leftAt));
      };
      const hasInstalledSpecials = (item: {
        id: string;
        category: CategoryTab;
        format: CatalogMediaEntry['format'];
        tmdbId: number;
      }) => {
        const own = installedSpecialSeries.get(item.id);
        if (!own) return false;
        const mapped = own.map((ep) => ({
          season: ep.ParentIndexNumber ?? 1,
          number: ep.IndexNumber ?? 1,
          title: ep.Name || `Episode ${ep.IndexNumber ?? 1}`,
          overview: ep.Overview || '',
          durationMin: ep.RunTimeTicks
            ? Math.max(1, Math.round(ep.RunTimeTicks / TICKS_PER_MINUTE))
            : 0,
          airDate: ep.PremiereDate?.slice(0, 10) || '',
          // Check with downloaded: false so extras and movies do not trigger the Specials badge
          downloaded: false,
          airsBeforeSeason: ep.AirsBeforeSeasonNumber,
          airsBeforeEpisode: ep.AirsBeforeEpisodeNumber,
          airsAfterSeason: ep.AirsAfterSeasonNumber,
        }));
        const classified = classifySpecials(mapped, {
          usualRuntimeMin: usualRuntime(mapped.filter((ep) => ep.season > 0)),
          movies: item.category === 'anime' ? genres?.getMovies(keyOf(item)) : undefined,
        });
        return hasStandaloneSpecials(classified);
      };
      const findStatuses = await history?.createStatusFinder(session.userId);
      res.json({
        items: listed.map((item) => {
          const known = facts?.get(refOf(item));
          const isInstalledMovie =
            item.libraryStatus === 'ready' && catalogMediaType(item.format) === 'movie';
          const shown = {
            ...withAnimeGenres(withFacts(item, known), genres?.get(keyOf(item))),
            shelved: filled?.shelved.has(item.id) || isLeft(item) || undefined,
            listStatuses: item.category === 'anime' ? findStatuses?.(keyOf(item)) : undefined,
            hasSpecials: known?.hasSpecials || hasInstalledSpecials(item) || undefined,
            newSeason: findNewSeason(known, seasonsByItem.get(item.id) ?? new Set()),
            upcoming: isInstalledMovie ? undefined : findUpcoming(known),
          };
          const isSeries = catalogMediaType(item.format) === 'tv';
          const episodes = (isSeries && facts?.getEpisodes(item.tmdbId)) || [];
          return withJoined(shown, findJoined(episodes, genres?.getRuns(keyOf(item))));
        }),
      });
    } catch (err) {
      sendJellyfinError(req, res, err, 'Could not load library');
    }
  });

  // Load full real episodes + storage size for a Jellyfin series or movie
  router.get('/:jellyfinId/detail', requireAuth, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const jellyfinId = String(req.params.jellyfinId);
    try {
      const [jfItem, watchThresholds] = await Promise.all([
        jellyfin.getItem(session.userId, session.jellyfinToken, jellyfinId),
        resolveWatchThresholds(jellyfin, keyLoader, session.jellyfinToken),
      ]);
      if (jfItem.Type !== 'Series') {
        const { items, rewatch } = rewatches?.view(session.userId, jfItem.Id, [jfItem]) ?? {
          items: [jfItem],
          rewatch: undefined,
        };
        const shownMovie = items[0];
        res.json({
          episodes: [],
          sizeGB: jfItem.MediaSources?.[0]?.Size
            ? Number((jfItem.MediaSources[0].Size / 1024 ** 3).toFixed(1))
            : undefined,
          ...titleWatchState(shownMovie, [], watchThresholds, rewatch),
        });
        return;
      }

      const saved = await jellyfin.getSeriesEpisodes(
        session.userId,
        session.jellyfinToken,
        jellyfinId
      );
      const { items: eps, rewatch } = rewatches?.view(session.userId, jellyfinId, saved) ?? {
        items: saved,
        rewatch: undefined,
      };

      const taken = new Set(eps.map((ep) => `${ep.ParentIndexNumber ?? 1}:${ep.IndexNumber ?? 1}`));

      const rawEpisodes = eps.flatMap((ep) => {
        const src = ep.MediaSources?.[0];
        const durationMin = ep.RunTimeTicks
          ? Math.max(1, Math.round(ep.RunTimeTicks / TICKS_PER_MINUTE))
          : 0;

        const first = {
          jellyfinEpisodeId: ep.Id,
          season: ep.ParentIndexNumber ?? 1,
          number: ep.IndexNumber ?? 1,
          title: ep.Name || `Episode ${ep.IndexNumber ?? 1}`,
          overview: ep.Overview || '',
          durationMin,
          airDate: ep.PremiereDate?.slice(0, 10) || '',
          still: ep.ImageTags?.Primary
            ? `/api/library/image/${encodeURIComponent(ep.Id)}/Primary?w=600&tag=${encodeURIComponent(ep.ImageTags.Primary)}`
            : '',
          downloaded: true,
          unnumbered: ep.IndexNumber === undefined ? true : undefined,
          watched: Boolean(ep.UserData?.Played),
          progressPct: progressPercent(ep, watchThresholds),
          sizeGB: src?.Size ? src.Size / 1024 ** 3 : undefined,
          airsBeforeSeason: ep.AirsBeforeSeasonNumber,
          airsBeforeEpisode: ep.AirsBeforeEpisodeNumber,
          airsAfterSeason: ep.AirsAfterSeasonNumber,
        };
        // One file can hold several episodes, and each of them is installed
        const others = [];
        for (let n = first.number + 1; n <= (ep.IndexNumberEnd ?? 0); n += 1) {
          if (taken.has(`${first.season}:${n}`)) continue;
          others.push({
            ...first,
            number: n,
            title: `Episode ${n}`,
            sizeGB: undefined,
            airsBeforeSeason: undefined,
            airsBeforeEpisode: undefined,
            airsAfterSeason: undefined,
          });
        }
        return [first, ...others];
      });
      const tmdbId = Number(jfItem.ProviderIds?.Tmdb || 0);
      const hasSeasonZero = rawEpisodes.some((ep) => ep.season === 0);
      const searchMovies =
        hasSeasonZero && seerr.isOn
          ? await seerr
              .findRelatedMovies(jfItem.Name || '', jfItem.OriginalTitle)
              .catch(() => [])
          : [];
      const animeMovies = tmdbId > 0 ? (genres?.getMovies(`tv:${tmdbId}`) ?? []) : [];
      const episodes = classifySpecials(rawEpisodes, {
        usualRuntimeMin: usualRuntime(rawEpisodes.filter((ep) => ep.season > 0)),
        movies: [...animeMovies, ...searchMovies],
      });

      res.json({
        episodes,
        sizeGB: toGB(sumBytes(eps)),
        ...titleWatchState(
          jfItem,
          eps,
          watchThresholds,
          rewatch,
          missing?.list(session.userId, jfItem, saved)
        ),
      });
    } catch (err) {
      sendJellyfinError(req, res, err, 'Failed to load item detail');
    }
  });

  // Watch a title again, or only some of its seasons, with its own progress
  router.put('/:jellyfinId/rewatch', requireAuth, async (req: AuthenticatedRequest, res) => {
    const { seasons } = (req.body || {}) as { seasons?: unknown };
    const isValid =
      seasons === undefined ||
      (Array.isArray(seasons) && seasons.length > 0 && seasons.every(Number.isInteger));
    if (!isValid) {
      res.status(400).json({ error: 'Invalid seasons' });
      return;
    }
    await changeSeen(req, res, 'Could not start the rewatch', (itemId) =>
      rewatches!.start(req.session!, itemId, seasons as number[] | undefined)
    );
  });

  router.delete('/:jellyfinId/rewatch', requireAuth, async (req: AuthenticatedRequest, res) => {
    await changeSeen(req, res, 'Could not stop the rewatch', async (itemId) => {
      await rewatches!.stop(req.session!, itemId);
      return true;
    });
  });

  // Mark a title, a season or single episodes as watched or not watched
  router.put('/:jellyfinId/watched', requireAuth, async (req: AuthenticatedRequest, res) => {
    const { watched, season, episodes } = (req.body || {}) as Partial<MarkChoice>;
    const isValid =
      typeof watched === 'boolean' &&
      (season === undefined || Number.isInteger(season)) &&
      (episodes === undefined ||
        (Array.isArray(episodes) &&
          episodes.length > 0 &&
          episodes.every((ep) => Number.isInteger(ep?.season) && Number.isInteger(ep?.number))));
    if (!isValid) {
      res.status(400).json({ error: 'Invalid episodes' });
      return;
    }
    await changeSeen(req, res, 'Could not save the mark', (itemId) =>
      marks!.mark(req.session!, itemId, { watched, season, episodes })
    );
  });

  // Take a title out of Continue Watching until it is played again
  router.delete('/:jellyfinId/continue', requireAuth, (req: AuthenticatedRequest, res) => {
    profiles!.leaveTitle(req.session!.userId, String(req.params.jellyfinId));
    res.json({ ok: true });
  });

  // Admin: list remote artwork candidates for Not Installed (catalog) titles
  router.get('/tmdb/:mediaType/:tmdbId/remote-images', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const mediaType: ArtworkMediaType = req.params.mediaType === 'movie' ? 'movie' : 'tv';
    const tmdbId = Number(req.params.tmdbId);
    const type: ArtworkSlot = req.query.type === 'Backdrop' ? 'Backdrop' : 'Primary';
    const title = typeof req.query.title === 'string' ? req.query.title.trim() : '';
    if (!Number.isFinite(tmdbId) || tmdbId <= 0) {
      res.status(400).json({ error: 'Valid tmdbId required' });
      return;
    }

    try {
      const images = await findTitleArtwork(
        { jellyfin, seerr },
        session.jellyfinToken,
        { mediaType, tmdbId, name: title },
        type
      );
      res.json(withProviders(images));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load remote artwork';
      res.status(502).json({ error: message });
    }
  });

  // Admin: find artwork by a typed name, for when a title is hard to find
  router.get('/artwork-search', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const type: ArtworkSlot = req.query.type === 'Backdrop' ? 'Backdrop' : 'Primary';
    const name = typeof req.query.query === 'string' ? req.query.query.trim().slice(0, 200) : '';
    if (!name) {
      res.status(400).json({ error: 'Type a title to search for' });
      return;
    }
    try {
      const token = req.session!.jellyfinToken;
      res.json(withProviders(await searchArtwork({ jellyfin, seerr }, token, name, type)));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load remote artwork';
      res.status(502).json({ error: message });
    }
  });

  // Admin: persist custom artwork (Cover or Background) for installed or Not Installed titles
  router.post('/artwork', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const { tmdbId: rawTmdbId, mediaType: rawMediaType, jellyfinId, type, imageUrl, dataUrl } = (req.body || {}) as {
      tmdbId?: number;
      mediaType?: string;
      jellyfinId?: string;
      type?: string;
      imageUrl?: string;
      dataUrl?: string;
    };
    const imageType: ArtworkSlot | null =
      type === 'Backdrop' ? 'Backdrop' : type === 'Primary' ? 'Primary' : null;
    if (!imageType) {
      res.status(400).json({ error: 'Image type must be Primary or Backdrop' });
      return;
    }
    const mediaType: ArtworkMediaType = rawMediaType === 'movie' ? 'movie' : 'tv';
    const tmdbId = Number(rawTmdbId || 0);
    const jfId = typeof jellyfinId === 'string' && jellyfinId.trim() ? jellyfinId.trim() : '';
    if ((!Number.isFinite(tmdbId) || tmdbId <= 0) && !jfId) {
      res.status(400).json({ error: 'Valid tmdbId or jellyfinId required' });
      return;
    }

    try {
      let image: { buffer: Buffer; contentType: string };
      if (typeof dataUrl === 'string' && dataUrl.length > 0) {
        const parsed = parseDataUrlImage(dataUrl);
        if (!parsed) {
          res.status(400).json({ error: 'Choose a PNG, JPEG or WebP picture under 6 MB' });
          return;
        }
        image = parsed;
      } else if (typeof imageUrl === 'string' && /^https?:\/\//i.test(imageUrl)) {
        try {
          image = await fetchImageBuffer(imageUrl);
        } catch (err) {
          console.warn('[artwork] could not use a picture:', err);
          res.status(err instanceof UnsafeRemoteUrlError ? 400 : 502).json({
            error:
              err instanceof ArtworkTooBigError
                ? 'This artwork is too big'
                : 'This artwork cannot be used. Choose another one.',
          });
          return;
        }
      } else {
        res.status(400).json({ error: 'Provide either a remote artwork URL or an uploaded image' });
        return;
      }

      let resolvedTmdbId = tmdbId;
      let resolvedMediaType = mediaType;

      if (jfId) {
        await jellyfin.uploadItemImage(
          session.jellyfinToken,
          jfId,
          imageType,
          image.buffer.toString('base64'),
          image.contentType
        );
      }

      let freshJf: JellyfinItemDto | null = null;
      if (jfId) {
        freshJf = await jellyfin.getItem(session.userId, session.jellyfinToken, jfId).catch(() => null);
        if (freshJf) {
          if (resolvedTmdbId <= 0) resolvedTmdbId = Number(freshJf.ProviderIds?.Tmdb || 0);
          resolvedMediaType = freshJf.Type === 'Movie' ? 'movie' : 'tv';
        }
      }

      let customUrls: { poster?: string; backdrop?: string; artworkBytes: number } = {
        artworkBytes: 0,
      };
      if (artwork && resolvedTmdbId > 0) {
        artwork.saveBuffer(
          resolvedMediaType,
          resolvedTmdbId,
          imageType,
          image.buffer,
          image.contentType
        );
        customUrls = artwork.getUrls(resolvedMediaType, resolvedTmdbId);
        if (jfId) {
          artwork.markSynced(resolvedMediaType, resolvedTmdbId, imageType, jfId);
        }
      }

      const jfPrimary = freshJf?.ImageTags?.Primary
        ? `/api/library/image/${encodeURIComponent(freshJf.Id)}/Primary?w=500&tag=${encodeURIComponent(freshJf.ImageTags.Primary)}`
        : '';
      const jfBackdrop = freshJf?.BackdropImageTags?.[0]
        ? `/api/library/image/${encodeURIComponent(freshJf.Id)}/Backdrop?w=1280&tag=${encodeURIComponent(freshJf.BackdropImageTags[0])}`
        : '';

      const catEntry =
        resolvedTmdbId > 0
          ? catalog.list().find((e) => {
              const eType: ArtworkMediaType =
                e.format === 'movie' || e.format === 'anime-movie' ? 'movie' : 'tv';
              return e.tmdbId === resolvedTmdbId && eType === resolvedMediaType;
            })
          : undefined;

      const poster = customUrls.poster || jfPrimary || catEntry?.poster || '';
      const backdrop = customUrls.backdrop || jfBackdrop || catEntry?.backdrop || poster;
      res.json({ poster, backdrop, artworkBytes: customUrls.artworkBytes });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update artwork';
      res.status(502).json({ error: message });
    }
  });

  // Admin: list remote artwork candidates (Cover or Background) from Jellyfin providers
  router.get('/:jellyfinId/remote-images', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const jellyfinId = String(req.params.jellyfinId);
    const type = req.query.type === 'Backdrop' ? 'Backdrop' : 'Primary';
    try {
      const data = await jellyfin.getRemoteImages(session.jellyfinToken, jellyfinId, type);
      const images = (data.Images || [])
        .filter((img) => Boolean(img.Url && img.ProviderName))
        .map((img) => ({
          url: img.Url!,
          thumbnailUrl: img.ThumbnailUrl || img.Url!,
          provider: img.ProviderName!,
          width: img.Width || 0,
          height: img.Height || 0,
          language: (img.Language || '').trim().toLowerCase(),
          rating: typeof img.CommunityRating === 'number' ? Number(img.CommunityRating.toFixed(1)) : 0,
        }));
      res.json(withProviders(images));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load remote artwork';
      res.status(502).json({ error: message });
    }
  });

  // Live TMDB detail (seasons, episodes, studio, cast, airing status) via Seerr
  router.get('/tmdb/:mediaType/:tmdbId', requireAuth, async (req: AuthenticatedRequest, res) => {
    const mediaType = req.params.mediaType === 'movie' ? 'movie' : 'tv';
    const tmdbId = Number(req.params.tmdbId);
    if (!Number.isFinite(tmdbId) || tmdbId <= 0) {
      res.status(400).json({ error: 'Valid tmdbId required' });
      return;
    }
    try {
      const loaded = await seerr.getMediaDetail(mediaType, tmdbId);
      if (!loaded) {
        res.status(404).json({ error: 'TMDB metadata not found' });
        return;
      }
      const animeKey = `${mediaType}:${tmdbId}`;
      const hasSeasonZero =
        mediaType === 'tv' && loaded.episodes.some((ep) => ep.season === 0);
      const [, searchMovies] = await Promise.all([
        loaded.category === 'anime'
          ? genres?.refresh([{ ...loaded, key: animeKey }], FACTS_WAIT_MS)
          : undefined,
        hasSeasonZero && seerr.isOn
          ? seerr.findRelatedMovies(loaded.title, loaded.originalTitle).catch(() => [])
          : Promise.resolve([]),
      ]);
      const animeMovies =
        loaded.category === 'anime' ? (genres?.getMovies(animeKey) ?? []) : [];
      const combinedMovies = [...animeMovies, ...searchMovies];
      const classifiedEpisodes = classifySpecials(loaded.episodes, {
        usualRuntimeMin: loaded.runtimeMin,
        movies: combinedMovies,
      });
      const classifiedLoaded = { ...loaded, episodes: classifiedEpisodes };
      facts?.remember(classifiedLoaded, combinedMovies);
      // Seerr only knows the posters of seasons when it reads them from TMDB
      const posters = classifiedLoaded.seasons?.some((s) => !s.poster)
        ? await arr?.getSeasonPosters(tmdbId)
        : undefined;
      const seasons = classifiedLoaded.seasons?.map((s) => ({
        ...s,
        poster: s.poster || posters?.get(s.number) || '',
      }));
      const joined = classifiedLoaded.incomplete
        ? undefined
        : findJoined(classifiedLoaded.episodes, genres?.getRuns(animeKey));
      const detail = withJoined(
        withAnimeGenres({ ...classifiedLoaded, seasons }, genres?.get(animeKey)),
        joined
      );
      const { userId } = req.session!;
      const key = `tmdb-${mediaType}-${tmdbId}`;
      const seen =
        detail.category === 'anime' && mediaType === 'tv'
          ? history?.findSeen(userId, toWholeTitle(key, detail))
          : undefined;
      if (!seen?.size) {
        res.json(detail);
        return;
      }
      res.json({
        ...detail,
        episodes: detail.episodes.map((ep) => ({
          ...ep,
          watched:
            seen.has(episodeKey(ep.season, ep.number)) &&
            // A rewatch has its own progress
            !rewatches?.isRunning(userId, `${key}:${ep.season}`),
        })),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load TMDB detail';
      res.status(502).json({ error: message });
    }
  });

  router.get('/trailers/:mediaType/:tmdbId', requireAuth, async (req, res) => {
    const mediaType = req.params.mediaType === 'movie' ? 'movie' : 'tv';
    const tmdbId = Number(req.params.tmdbId);
    if (!Number.isInteger(tmdbId) || tmdbId <= 0) {
      res.status(400).json({ error: 'Valid tmdbId required' });
      return;
    }
    try {
      res.json({ trailers: await trailers.list(mediaType, tmdbId) });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load trailers';
      res.status(502).json({ error: message });
    }
  });

  router.get('/related/:mediaType/:tmdbId', requireAuth, async (req: AuthenticatedRequest, res) => {
    const mediaType = req.params.mediaType === 'movie' ? 'movie' : 'tv';
    const tmdbId = Number(req.params.tmdbId);
    if (!Number.isInteger(tmdbId) || tmdbId <= 0) {
      res.status(400).json({ error: 'Valid tmdbId required' });
      return;
    }
    try {
      const titles = (await related?.list(mediaType, tmdbId)) ?? [];
      // Whoever cannot open Discover only gets what is in the library
      const seesAll = Boolean(req.session && canDiscover?.(req.session));
      res.json({ titles: seesAll ? titles : titles.map(({ key }) => ({ key })) });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load related titles';
      res.status(502).json({ error: message });
    }
  });

  // Admin: add a Not Installed (0 MB) title to the shared server catalog
  router.post('/catalog', requireAdmin, (req, res) => {
    const body = req.body as Partial<CatalogMediaEntry>;
    if (!body.id || !body.title || !body.category || !body.format) {
      res.status(400).json({ error: 'Missing required catalog item fields' });
      return;
    }
    const isMovie = body.format === 'movie' || body.format === 'anime-movie';
    const releaseDate = (body.releaseDate || '').trim().slice(0, 10);
    const saved = catalog.upsert({
      id: body.id,
      tmdbId: Number(body.tmdbId || 0),
      category: body.category,
      format: body.format,
      title: body.title,
      year: body.year || releaseDate.slice(0, 4),
      releaseDate,
      rating: Number(body.rating || 0),
      poster: body.poster || '',
      backdrop: body.backdrop || body.poster || '',
      overview: body.overview || '',
      genres: Array.isArray(body.genres) ? body.genres : [],
      runtimeMin: Number(body.runtimeMin || 0),
      episodesCount: body.episodesCount,
      seasonsCount: body.seasonsCount,
      releaseStatus: resolveReleaseStatus(
        body.releaseStatus,
        releaseDate,
        isMovie ? 'movie' : 'tv'
      ),
      studio: body.studio || '',
      studios: Array.isArray(body.studios) ? body.studios : undefined,
    });
    res.status(201).json({ item: mapCatalogEntry(saved, artwork) });
  });

  // Admin: remove a Not Installed title from the shared catalog
  router.delete('/catalog/:id', requireAdmin, (req, res) => {
    const id = String(req.params.id);
    const mediaTypeParam =
      req.query.mediaType === 'movie'
        ? 'movie'
        : req.query.mediaType === 'tv'
          ? 'tv'
          : undefined;
    const target = catalog.list().find(
      (e) =>
        e.id === id ||
        (mediaTypeParam !== undefined &&
          e.tmdbId > 0 &&
          String(e.tmdbId) === id &&
          catalogMediaType(e.format) === mediaTypeParam)
    );
    if (artwork && target && target.tmdbId > 0) {
      artwork.remove(catalogMediaType(target.format), target.tmdbId);
    }
    catalog.remove(target ? target.id : id, mediaTypeParam);
    res.json({ ok: true });
  });

  return router;
}
