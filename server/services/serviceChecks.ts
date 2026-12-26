import fs from 'node:fs';
import { fetchFrom } from './arrRequest.js';
import { JellyfinClient } from './jellyfinClient.js';
import { QbitClient } from './qbitClient.js';
import { probeSyncplay } from './syncplay/probe.js';

const TIMEOUT_MS = 8000;

/** Every service of a host, with the ones that never show in the app by themselves. */
export type ServiceId =
  | 'jellyfin'
  | 'seerr'
  | 'sonarr'
  | 'radarr'
  | 'prowlarr'
  | 'bazarr'
  | 'qbit'
  | 'gluetun'
  | 'syncplay'
  | 'anilist'
  | 'opensubtitles'
  | 'storage';

export const SERVICE_NAMES: Record<ServiceId, string> = {
  jellyfin: 'Jellyfin',
  seerr: 'Seerr',
  sonarr: 'Sonarr',
  radarr: 'Radarr',
  prowlarr: 'Prowlarr',
  bazarr: 'Bazarr',
  qbit: 'qBittorrent',
  gluetun: 'Gluetun',
  syncplay: 'Syncplay',
  anilist: 'AniList',
  opensubtitles: 'OpenSubtitles.com',
  storage: 'Storage',
};

/** What an admin entered for one service. Fields it does not have are blank. */
export interface ServiceEntry {
  address: string;
  apiKey: string;
  username: string;
  password: string;
}

const ask = (name: string, url: string, headers: Record<string, string> = {}) =>
  fetchFrom(name, url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });

/** The title of the page at an address, which tells what runs there. */
const PAGE_TITLES: Partial<Record<ServiceId, RegExp>> = {
  sonarr: /sonarr/i,
  radarr: /radarr/i,
  prowlarr: /prowlarr/i,
  bazarr: /bazarr/i,
  qbit: /qbittorrent/i,
};

/** Whether this service, and no other, answers at an address. Nobody has to sign in for it. */
export async function isServiceAt(
  id: ServiceId,
  address: string,
  timeoutMs: number
): Promise<boolean> {
  const read = async (path: string) => {
    const res = await fetch(`${address}${path}`, { signal: AbortSignal.timeout(timeoutMs) });
    return (await res.text()).slice(0, 20_000);
  };
  try {
    if (id === 'jellyfin')
      return /"ProductName":"Jellyfin/i.test(await read('/System/Info/Public'));
    if (id === 'seerr') return /"version".*"commitTag"/.test(await read('/api/v1/status'));
    const title = PAGE_TITLES[id];
    if (!title) return false;
    return title.test(/<title>([^<]*)/i.exec(await read('/'))?.[1] ?? '');
  } catch {
    return false;
  }
}

async function checkArr(id: ServiceId, version: string, { address, apiKey }: ServiceEntry) {
  const name = SERVICE_NAMES[id];
  if (!apiKey) throw new Error(`Enter the API key of ${name}`);
  const res = await ask(name, `${address}/api/${version}/system/status`, { 'X-Api-Key': apiKey });
  if (res.status === 401 || res.status === 403) throw new Error('The API key is wrong');
  const status = (await res.json().catch(() => null)) as { appName?: string } | null;
  if (status?.appName !== name) throw new Error(`This is not ${name}`);
}

const CHECKS: Record<ServiceId, (entry: ServiceEntry) => Promise<void>> = {
  async jellyfin({ address, apiKey }) {
    const res = await ask('Jellyfin', `${address}/System/Info/Public`);
    const info = (await res.json().catch(() => null)) as { ProductName?: string } | null;
    if (!info?.ProductName?.startsWith('Jellyfin')) throw new Error('This is not Jellyfin');
    if (!apiKey) return;
    const { status } = await ask('Jellyfin', `${address}/System/Info`, {
      Authorization: new JellyfinClient(address).authHeader(apiKey),
    });
    if (status === 401 || status === 403) throw new Error('The API key is wrong');
  },
  async seerr({ address, apiKey }) {
    if (!(await isServiceAt('seerr', address, TIMEOUT_MS))) {
      await ask('Seerr', address);
      throw new Error('This is not Seerr');
    }
    if (!apiKey) throw new Error('Enter the API key of Seerr');
    const res = await ask('Seerr', `${address}/api/v1/auth/me`, { 'X-Api-Key': apiKey });
    if (!res.ok) throw new Error('The API key is wrong');
  },
  sonarr: (entry) => checkArr('sonarr', 'v3', entry),
  radarr: (entry) => checkArr('radarr', 'v3', entry),
  prowlarr: (entry) => checkArr('prowlarr', 'v1', entry),
  async bazarr({ address, apiKey }) {
    if (!apiKey) throw new Error('Enter the API key of Bazarr');
    const res = await ask('Bazarr', `${address}/api/system/status`, { 'X-Api-Key': apiKey });
    if (res.status === 401 || res.status === 403) throw new Error('The API key is wrong');
    const body = (await res.json().catch(() => null)) as { data?: { bazarr_version?: string } };
    if (!body?.data?.bazarr_version) throw new Error('This is not Bazarr');
  },
  async qbit({ address, username, password }) {
    const { ok, version, error } = await new QbitClient(address, { username, password }).ping();
    if (!ok) throw new Error(error ?? 'qBittorrent does not answer');
    if (!/^v\d/.test(version ?? '')) throw new Error('This is not qBittorrent');
  },
  async gluetun({ address, apiKey }) {
    if (!address) return;
    const res = await ask(
      'Gluetun',
      `${address}/v1/publicip/ip`,
      apiKey ? { 'X-API-Key': apiKey } : {}
    );
    if (res.status === 401 || res.status === 403) throw new Error('The API key is wrong');
    const body = (await res.json().catch(() => null)) as object | null;
    if (!body || !('public_ip' in body)) throw new Error('This is not Gluetun');
  },
  async syncplay({ address }) {
    if (!(await probeSyncplay(address)).ok) throw new Error('No Syncplay server answers there');
  },
  async anilist({ username: clientId, password: secret }) {
    if (!/^\d+$/.test(clientId)) throw new Error('The client ID is a number');
    if (!secret) return;
    // A made-up code is always refused, but only a wrong client is named as the reason
    const res = await fetchFrom('AniList', 'https://anilist.co/api/v2/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        grant_type: 'authorization_code',
        client_id: clientId,
        client_secret: secret,
        redirect_uri: 'https://example.com',
        code: 'check',
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    if (body?.error === 'invalid_client') throw new Error('The client ID or secret is wrong');
  },
  async opensubtitles({ apiKey }) {
    const res = await ask(
      'OpenSubtitles.com',
      'https://api.opensubtitles.com/api/v1/infos/formats',
      {
        'Api-Key': apiKey,
        'User-Agent': 'YotsubaClover v1',
      }
    );
    if (res.status === 401 || res.status === 403) throw new Error('The app key is wrong');
  },
  async storage({ address }) {
    if (!fs.existsSync(address)) throw new Error('Yotsuba cannot find this folder');
  },
};

/** Tries a service once. Throws with what is wrong, in words for the person who set it up. */
export async function checkService(id: ServiceId, entry: ServiceEntry): Promise<void> {
  try {
    await CHECKS[id](entry);
  } catch (err) {
    // A mixed up address looks like a wrong key otherwise
    const others = (Object.keys(PAGE_TITLES) as ServiceId[]).filter((other) => other !== id);
    if (PAGE_TITLES[id]) {
      const answers = await Promise.all(others.map((o) => isServiceAt(o, entry.address, 3000)));
      const other = others[answers.indexOf(true)];
      if (other) throw new Error(`This is ${SERVICE_NAMES[other]}, not ${SERVICE_NAMES[id]}`);
    }
    throw err;
  }
}
