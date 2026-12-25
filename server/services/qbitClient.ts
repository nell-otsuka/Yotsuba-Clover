import { fetchFrom } from './arrRequest.js';

export interface QbitTorrentDto {
  hash: string;
  name: string;
  progress: number; // 0..1
  dlspeed: number; // bytes/s
  eta: number; // seconds
  num_seeds: number;
  num_complete: number;
  size: number; // bytes
  amount_left: number; // bytes
  state: string;
  category: string;
  tags: string;
  save_path: string;
  content_path?: string;
}

export interface QbitFileDto {
  index: number;
  /** Path inside the torrent. */
  name: string;
  size: number; // bytes
  progress: number; // 0..1
  priority: number;
}

export type TorrentSource = { magnet: string } | { file: Blob };

export interface QbitTransferInfoDto {
  dl_info_speed: number;
  up_info_speed: number;
  connection_status: string;
}

export class QbitClient {
  constructor(private readonly baseUrl: string) {}

  private request(path: string, init: RequestInit = {}): Promise<Response> {
    return fetchFrom('qBittorrent', `${this.baseUrl}${path}`, {
      signal: AbortSignal.timeout(10_000),
      ...init,
    });
  }

  async getTorrents(): Promise<QbitTorrentDto[]> {
    // Without qBittorrent there are no torrents, and everything else still works
    if (!this.baseUrl) return [];
    const res = await this.request('/api/v2/torrents/info?filter=all');
    if (!res.ok) throw new Error(`qBittorrent did not answer (${res.status})`);
    return (await res.json()) as QbitTorrentDto[];
  }

  async getFiles(hash: string): Promise<QbitFileDto[]> {
    const res = await this.request(`/api/v2/torrents/files?hash=${hash}`);
    // A magnet link has no list of files until the first peers have answered
    if (res.status === 409) return [];
    if (!res.ok) throw new Error(`qBittorrent did not list the files (${res.status})`);
    return (await res.json()) as QbitFileDto[];
  }

  async getCategories(): Promise<Record<string, { savePath: string }>> {
    const res = await this.request('/api/v2/torrents/categories');
    if (!res.ok) throw new Error(`qBittorrent did not list its categories (${res.status})`);
    return (await res.json()) as Record<string, { savePath: string }>;
  }

  async getDefaultSavePath(): Promise<string> {
    const res = await this.request('/api/v2/app/defaultSavePath');
    if (!res.ok) throw new Error(`qBittorrent did not tell its folder (${res.status})`);
    return (await res.text()).trim();
  }

  /** Adds a torrent that stops as soon as its list of files is known. */
  async addForInspection(
    source: TorrentSource,
    { tag, category, savePath }: { tag: string; category: string; savePath: string }
  ): Promise<void> {
    const form = new FormData();
    if ('magnet' in source) form.set('urls', source.magnet);
    else form.set('torrents', source.file, 'release.torrent');
    form.set('tags', tag);
    form.set('category', category);
    form.set('savepath', savePath);
    form.set('autoTMM', 'false');
    form.set('contentLayout', 'Subfolder');
    form.set('stopCondition', 'MetadataReceived');
    const res = await this.request('/api/v2/torrents/add', { method: 'POST', body: form });
    const answer = await res.text().catch(() => '');
    if (!res.ok || /^fails/i.test(answer)) throw new Error('qBittorrent did not accept the torrent');
  }

  /** Skips the limit of active downloads, so that the list of files never has to wait. */
  setForced(hash: string, forced: boolean): Promise<void> {
    return this.change('setForceStart', { hashes: hash, value: String(forced) });
  }

  async setWanted(hash: string, indexes: number[], wanted: boolean): Promise<void> {
    if (indexes.length === 0) return;
    await this.change('filePrio', { hash, id: indexes.join('|'), priority: wanted ? '1' : '0' });
  }

  start(hash: string): Promise<void> {
    return this.change('start', { hashes: hash });
  }

  stop(hash: string): Promise<void> {
    return this.change('stop', { hashes: hash });
  }

  private async change(action: string, values: Record<string, string>): Promise<void> {
    const res = await this.request(`/api/v2/torrents/${action}`, {
      method: 'POST',
      body: new URLSearchParams(values),
    });
    if (!res.ok) throw new Error(`qBittorrent refused the change (${action}, ${res.status})`);
  }

  async getTransferInfo(): Promise<QbitTransferInfoDto | null> {
    try {
      const res = await this.request('/api/v2/transfer/info');
      if (!res.ok) return null;
      return (await res.json()) as QbitTransferInfoDto;
    } catch {
      return null;
    }
  }

  async deleteTorrents(hashes: string[], deleteFiles = true): Promise<void> {
    const unique = [...new Set(hashes.filter(Boolean).map((h) => h.toLowerCase()))];
    if (unique.length === 0) return;
    const form = new URLSearchParams({
      hashes: unique.join('|'),
      deleteFiles: deleteFiles ? 'true' : 'false',
    });
    const res = await this.request('/api/v2/torrents/delete', {
      method: 'POST',
      body: form,
    });
    if (!res.ok) {
      throw new Error(`qBittorrent delete failed (${res.status})`);
    }
  }

  async ping(): Promise<{ ok: boolean; version?: string }> {
    try {
      const res = await this.request('/api/v2/app/version');
      if (!res.ok) return { ok: false };
      return { ok: true, version: (await res.text()).trim() };
    } catch {
      return { ok: false };
    }
  }
}
