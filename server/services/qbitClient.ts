export interface QbitTorrentDto {
  hash: string;
  name: string;
  progress: number; // 0..1
  dlspeed: number; // bytes/s
  eta: number; // seconds
  num_seeds: number;
  num_complete: number;
  size: number; // bytes
  state: string;
  category: string;
}

export interface QbitTransferInfoDto {
  dl_info_speed: number;
  up_info_speed: number;
  connection_status: string;
}

export class QbitClient {
  constructor(private readonly baseUrl: string) {}

  private request(path: string, init: RequestInit = {}): Promise<Response> {
    return fetch(`${this.baseUrl}${path}`, { signal: AbortSignal.timeout(10_000), ...init });
  }

  async getTorrents(): Promise<QbitTorrentDto[]> {
    try {
      const res = await this.request('/api/v2/torrents/info?filter=all');
      if (!res.ok) return [];
      return (await res.json()) as QbitTorrentDto[];
    } catch {
      return [];
    }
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
