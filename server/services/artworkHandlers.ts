import fs from 'node:fs';
import {
  type ArtworkOption,
  type ExternalArtworkFetcher,
  uniqueImages,
} from './artworkFinder.js';
import { fetchExternalArtwork } from './artworkSources.js';
import type { JellyfinClient, JellyfinItemDto } from './jellyfinClient.js';
import {
  ArtworkTooBigError,
  buildLibraryImageUrl,
  fetchImageBuffer,
  type ImageBufferResult,
  parseDataUrlImage,
  UnsafeRemoteUrlError,
  withProviders,
} from './remoteArtwork.js';
import type { ArtworkMediaType, ArtworkOwner, ArtworkSlot, ArtworkStore } from '../store/artworkStore.js';
import type { CatalogStore } from '../store/catalogStore.js';

interface ArtworkSaveBody {
  tmdbId?: number;
  /** The card of a series, which keeps its pictures here. */
  entryId?: number;
  mediaType?: string;
  jellyfinId?: string;
  type?: string;
  imageUrl?: string;
  dataUrl?: string;
}

type ArtworkSaveResult =
  | { ok: true; poster: string; backdrop: string; artworkBytes: number }
  | { ok: false; status: number; error: string };

interface ParsedArtworkTarget {
  imageType: ArtworkSlot;
  mediaType: ArtworkOwner['kind'];
  tmdbId: number;
  jfId: string;
}

/** Creates a background syncer that pushes stored custom artwork files to Jellyfin. */
export function createCustomArtworkSyncer(
  artwork: ArtworkStore | undefined,
  jellyfin: JellyfinClient
) {
  const syncing = new Set<string>();
  return (
    token: string,
    jellyfinId: string,
    mediaType: ArtworkMediaType,
    tmdbId: number
  ): void => {
    if (!artwork || !jellyfinId || tmdbId <= 0) return;
    for (const slot of ['Primary', 'Backdrop'] as ArtworkSlot[]) {
      const file = artwork.readFile(mediaType, tmdbId, slot);
      if (!file || file.syncedJellyfinId === jellyfinId) continue;
      const syncKey = `${jellyfinId}:${slot}:${file.updatedAt}`;
      if (syncing.has(syncKey)) continue;
      syncing.add(syncKey);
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
          syncing.delete(syncKey);
        });
    }
  };
}

/** Validates and resolves a stored custom artwork file for GET /custom-artwork. */
export function resolveCustomArtworkFile(
  artwork: ArtworkStore | undefined,
  mediaTypeParam: string,
  tmdbIdParam: string,
  imageTypeParam: string
): { status: 400 | 404 } | { status: 200; filePath: string; contentType: string } {
  if (!artwork) return { status: 404 };
  const kinds: ArtworkOwner['kind'][] = ['movie', 'tv', 'anime'];
  const mediaType = kinds.find((kind) => kind === mediaTypeParam);
  const tmdbId = Number(tmdbIdParam);
  const slot: ArtworkSlot | null =
    imageTypeParam === 'Backdrop' ? 'Backdrop' : imageTypeParam === 'Primary' ? 'Primary' : null;
  if (!mediaType || !slot || !Number.isFinite(tmdbId) || tmdbId <= 0) return { status: 400 };
  const file = artwork.readFile(mediaType, tmdbId, slot);
  if (!file) return { status: 404 };
  return { status: 200, filePath: file.filePath, contentType: file.contentType };
}

async function resolveArtworkInput(
  body: ArtworkSaveBody
): Promise<{ ok: true; image: ImageBufferResult } | { ok: false; status: number; error: string }> {
  if (typeof body.dataUrl === 'string' && body.dataUrl.length > 0) {
    const parsed = parseDataUrlImage(body.dataUrl);
    if (!parsed) {
      return { ok: false, status: 400, error: 'Choose a PNG, JPEG or WebP picture under 6 MB' };
    }
    return { ok: true, image: parsed };
  }
  if (typeof body.imageUrl === 'string' && /^https?:\/\//i.test(body.imageUrl)) {
    try {
      return { ok: true, image: await fetchImageBuffer(body.imageUrl) };
    } catch (err) {
      console.warn('[artwork] could not use a picture:', err);
      return {
        ok: false,
        status: err instanceof UnsafeRemoteUrlError ? 400 : 502,
        error:
          err instanceof ArtworkTooBigError
            ? 'This artwork is too big'
            : 'This artwork cannot be used. Choose another one.',
      };
    }
  }
  return {
    ok: false,
    status: 400,
    error: 'Provide either a remote artwork URL or an uploaded image',
  };
}

function parseArtworkTarget(body: ArtworkSaveBody): ParsedArtworkTarget | string {
  const imageType: ArtworkSlot | null =
    body.type === 'Backdrop' ? 'Backdrop' : body.type === 'Primary' ? 'Primary' : null;
  if (!imageType) return 'Image type must be Primary or Backdrop';
  const entryId = Number(body.entryId || 0);
  if (entryId > 0 && body.mediaType !== 'movie') {
    // Jellyfin has one picture for the whole series, so it is not changed there
    return { imageType, mediaType: 'anime', tmdbId: entryId, jfId: '' };
  }
  const mediaType: ArtworkMediaType = body.mediaType === 'movie' ? 'movie' : 'tv';
  const tmdbId = Number(body.tmdbId || 0);
  const jfId =
    typeof body.jellyfinId === 'string' && body.jellyfinId.trim() ? body.jellyfinId.trim() : '';
  if ((!Number.isFinite(tmdbId) || tmdbId <= 0) && !jfId) {
    return 'Valid tmdbId or jellyfinId required';
  }
  return { imageType, mediaType, tmdbId, jfId };
}

function persistCustomArtwork(
  artwork: ArtworkStore | undefined,
  target: ParsedArtworkTarget,
  image: ImageBufferResult
): { poster?: string; backdrop?: string; artworkBytes: number } {
  if (!artwork || target.tmdbId <= 0) return { artworkBytes: 0 };
  artwork.saveBuffer(
    target.mediaType,
    target.tmdbId,
    target.imageType,
    image.buffer,
    image.contentType
  );
  const urls = artwork.getUrls(target.mediaType, target.tmdbId);
  if (target.jfId) artwork.markSynced(target.mediaType, target.tmdbId, target.imageType, target.jfId);
  return urls;
}

function resolveSavedArtworkUrls(
  catalog: CatalogStore,
  target: { mediaType: ArtworkOwner['kind']; tmdbId: number },
  freshJf: JellyfinItemDto | null,
  customUrls: { poster?: string; backdrop?: string; artworkBytes: number }
) {
  const jfPrimary = freshJf?.ImageTags?.Primary
    ? buildLibraryImageUrl(freshJf.Id, 'Primary', 500, freshJf.ImageTags.Primary)
    : '';
  const jfBackdrop = freshJf?.BackdropImageTags?.[0]
    ? buildLibraryImageUrl(freshJf.Id, 'Backdrop', 1280, freshJf.BackdropImageTags[0])
    : '';
  if (target.mediaType === 'anime') {
    const { poster = '', backdrop = '', artworkBytes } = customUrls;
    return { ok: true as const, poster, backdrop, artworkBytes };
  }
  const catEntry =
    target.tmdbId > 0
      ? catalog.list().find((entry) => {
          const entryType: ArtworkMediaType =
            entry.format === 'movie' || entry.format === 'anime-movie' ? 'movie' : 'tv';
          return entry.tmdbId === target.tmdbId && entryType === target.mediaType;
        })
      : undefined;
  const poster = customUrls.poster || jfPrimary || catEntry?.poster || '';
  const backdrop = customUrls.backdrop || jfBackdrop || catEntry?.backdrop || poster;
  return { ok: true as const, poster, backdrop, artworkBytes: customUrls.artworkBytes };
}

/** Validates, uploads, and persists custom artwork for an installed or catalog title. */
export async function saveCustomArtwork(
  deps: { jellyfin: JellyfinClient; catalog: CatalogStore; artwork?: ArtworkStore },
  session: { userId: string; jellyfinToken: string },
  body: ArtworkSaveBody
): Promise<ArtworkSaveResult> {
  const target = parseArtworkTarget(body);
  if (typeof target === 'string') return { ok: false, status: 400, error: target };

  const input = await resolveArtworkInput(body);
  if (!input.ok) return input;

  let freshJf: JellyfinItemDto | null = null;
  if (target.jfId) {
    await deps.jellyfin.uploadItemImage(
      session.jellyfinToken,
      target.jfId,
      target.imageType,
      input.image.buffer.toString('base64'),
      input.image.contentType
    );
    freshJf = await deps.jellyfin.getItem(session.userId, session.jellyfinToken, target.jfId).catch(() => null);
  }
  const resolved: ParsedArtworkTarget = {
    ...target,
    tmdbId: target.tmdbId > 0 ? target.tmdbId : Number(freshJf?.ProviderIds?.Tmdb || 0),
    mediaType: freshJf ? (freshJf.Type === 'Movie' ? 'movie' : 'tv') : target.mediaType,
  };
  const customUrls = persistCustomArtwork(deps.artwork, resolved, input.image);
  return resolveSavedArtworkUrls(deps.catalog, resolved, freshJf, customUrls);
}

/** Loads and normalizes remote artwork candidates from Jellyfin and public artwork sources. */
export async function listJellyfinRemoteImages(
  jellyfin: JellyfinClient,
  token: string,
  jellyfinId: string,
  type: ArtworkSlot,
  userId?: string,
  external: ExternalArtworkFetcher = fetchExternalArtwork
) {
  const findExtra = async (): Promise<ArtworkOption[]> => {
    const item = userId ? await jellyfin.getItem(userId, token, jellyfinId) : null;
    if (!item?.Name) return [];
    return external(
      {
        name: item.Name,
        originalName: item.OriginalTitle,
        mediaType: item.Type === 'Movie' ? 'movie' : 'tv',
        year: item.ProductionYear,
        ids: item.ProviderIds,
        exact: true,
      },
      type
    );
  };
  const [listed, extra] = await Promise.all([
    Promise.allSettled([jellyfin.getRemoteImages(token, jellyfinId, type)]),
    findExtra().catch(() => []),
  ]);
  const [answer] = listed;
  if (answer.status === 'rejected' && extra.length === 0) throw answer.reason;
  const found = answer.status === 'fulfilled' ? (answer.value.Images ?? []) : [];
  const images: ArtworkOption[] = found
    .filter((img) => Boolean(img.Url && img.ProviderName))
    .map((img) => ({
      url: img.Url!,
      thumbnailUrl: img.ThumbnailUrl || img.Url!,
      provider: img.ProviderName!,
      width: img.Width || 0,
      height: img.Height || 0,
      language: img.Language?.trim().toLowerCase(),
      rating: typeof img.CommunityRating === 'number' ? Number(img.CommunityRating.toFixed(1)) : 0,
    }));

  return withProviders(uniqueImages([...images, ...extra]));
}
