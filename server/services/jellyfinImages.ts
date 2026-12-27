import type {
  JellyfinItemImageDto,
  JellyfinRemoteImagesResponse,
  JellyfinTransport,
} from './jellyfinTypes.js';

export function getRemoteImages(
  transport: JellyfinTransport,
  token: string,
  itemId: string,
  type: 'Primary' | 'Backdrop'
): Promise<JellyfinRemoteImagesResponse> {
  const params = new URLSearchParams({
    type,
    includeAllLanguages: 'true',
    limit: '100',
  });
  return transport.fetchJson<JellyfinRemoteImagesResponse>(
    `/Items/${encodeURIComponent(itemId)}/RemoteImages?${params.toString()}`,
    token
  );
}

export function getItemImages(
  transport: JellyfinTransport,
  token: string,
  itemId: string
): Promise<JellyfinItemImageDto[]> {
  return transport.fetchJson<JellyfinItemImageDto[]>(
    `/Items/${encodeURIComponent(itemId)}/Images`,
    token
  );
}

/**
 * Jellyfin appends new backdrops instead of replacing index 0 and can keep returning an old
 * BackdropImageTags[0] tag after reordering. Delete all previous backdrop indexes (highest to
 * lowest) so only the newly saved backdrop remains at index 0.
 */
async function replaceOldBackdrops(
  transport: JellyfinTransport,
  token: string,
  itemId: string,
  before: JellyfinItemImageDto[]
): Promise<void> {
  const beforeTags = new Set(
    before.filter((i) => i.ImageType === 'Backdrop' && i.ImageTag).map((i) => i.ImageTag!)
  );
  const after = (await getItemImages(transport, token, itemId))
    .filter((i) => i.ImageType === 'Backdrop' && typeof i.ImageIndex === 'number')
    .sort((a, b) => (a.ImageIndex ?? 0) - (b.ImageIndex ?? 0));
  if (after.length <= 1) return;

  const newest =
    after.find((i) => i.ImageTag && !beforeTags.has(i.ImageTag)) || after[after.length - 1];
  const keepIdx = newest?.ImageIndex ?? after[after.length - 1].ImageIndex!;

  const toDelete = after
    .map((i) => i.ImageIndex!)
    .filter((idx) => idx !== keepIdx)
    .sort((a, b) => b - a);

  for (const idx of toDelete) {
    await transport
      .request(`${transport.baseUrl()}/Items/${encodeURIComponent(itemId)}/Images/Backdrop/${idx}`, {
        method: 'DELETE',
        headers: { Authorization: transport.authHeader(token) },
      })
      .catch(() => undefined);
  }
}

async function saveItemImage(
  transport: JellyfinTransport,
  token: string,
  itemId: string,
  type: 'Primary' | 'Backdrop',
  url: string,
  init: RequestInit
): Promise<void> {
  const beforeBackdrops = type === 'Backdrop' ? await getItemImages(transport, token, itemId) : [];
  const res = await transport.request(url, init);
  if (!res.ok) throw new Error(`Jellyfin has a problem (${res.status})`);
  if (type === 'Backdrop') {
    await replaceOldBackdrops(transport, token, itemId, beforeBackdrops);
  }
}

export function downloadRemoteImage(
  transport: JellyfinTransport,
  token: string,
  itemId: string,
  type: 'Primary' | 'Backdrop',
  providerName: string,
  imageUrl: string
): Promise<void> {
  const params = new URLSearchParams({ type, imageUrl, providerName });
  const url = `${transport.baseUrl()}/Items/${encodeURIComponent(itemId)}/RemoteImages/Download?${params.toString()}`;
  return saveItemImage(transport, token, itemId, type, url, {
    method: 'POST',
    headers: { Authorization: transport.authHeader(token) },
  });
}

export function uploadItemImage(
  transport: JellyfinTransport,
  token: string,
  itemId: string,
  type: 'Primary' | 'Backdrop',
  base64Data: string,
  contentType: string
): Promise<void> {
  const url = `${transport.baseUrl()}/Items/${encodeURIComponent(itemId)}/Images/${type}`;
  return saveItemImage(transport, token, itemId, type, url, {
    method: 'POST',
    headers: {
      'Content-Type': contentType,
      Authorization: transport.authHeader(token),
    },
    body: base64Data,
  });
}
