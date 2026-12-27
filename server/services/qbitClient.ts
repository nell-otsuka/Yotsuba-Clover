import { fetchFrom } from './arrRequest.js';
import { Live, readLive } from '../utils/live.js';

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

export interface QbitLogin {
  username: string;
  password: string;
}

/** Older versions than 5.0 use other names. */
const OLD_ACTIONS: Record<string, string> = { start: 'resume', stop: 'pause' };

export class QbitClient {
  private cookie = '';
  private signingIn: Promise<void> | null = null;
  private loginError = '';

  constructor(
    private readonly address: Live<string>,
    private readonly login: Live<QbitLogin> = { username: '', password: '' }
  ) {}

  private get baseUrl(): string {
    return readLive(this.address);
  }

  get isOn(): boolean {
    return Boolean(this.baseUrl);
  }

  /** After the address or the login changed. */
  forgetLogin(): void {
    this.cookie = '';
    this.loginError = '';
  }

  private send(path: string, init: RequestInit): Promise<Response> {
    return fetchFrom('qBittorrent', `${this.baseUrl}${path}`, {
      signal: AbortSignal.timeout(10_000),
      ...init,
      headers: this.cookie ? { Cookie: this.cookie } : {},
    });
  }

  private async request(path: string, init: RequestInit = {}): Promise<Response> {
    const usedCookie = this.cookie;
    const res = await this.send(path, init);
    if (res.status !== 401 && res.status !== 403) return res;
    // Another request may have signed in again already
    if (this.cookie === usedCookie) {
      this.signingIn ??= this.signIn().finally(() => {
        this.signingIn = null;
      });
      await this.signingIn;
    }
    return this.send(path, init);
  }

  private async signIn(): Promise<void> {
    // qBittorrent blocks an address after a few wrong logins, so a refused one is never tried again
    if (this.loginError) throw new Error(this.loginError);
    const login = readLive(this.login);
    if (!login.password) throw new Error('qBittorrent needs a username and password');
    this.cookie = '';
    const res = await this.send('/api/v2/auth/login', {
      method: 'POST',
      body: new URLSearchParams({ ...login }),
    });
    const answer = await res.text().catch(() => '');
    if (res.status === 401 || /^fails/i.test(answer)) {
      this.loginError = 'qBittorrent refused the username or password';
      throw new Error(this.loginError);
    }
    if (res.status === 403) throw new Error('qBittorrent blocks this server after wrong logins');
    if (!res.ok) throw new Error(`qBittorrent did not sign in (${res.status})`);
    this.cookie = res.headers
      .getSetCookie()
      .map((cookie) => cookie.split(';')[0])
      .join('; ');
  }

  async getTorrents(filter: 'all' | 'active' = 'all'): Promise<QbitTorrentDto[]> {
    // Without qBittorrent there are no torrents, and everything else still works
    if (!this.baseUrl) return [];
    const res = await this.request(`/api/v2/torrents/info?filter=${filter}`);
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
    if ('file' in source) {
      // Its list of files is known from the start. Older versions call it paused.
      form.set('stopped', 'true');
      form.set('paused', 'true');
    }
    const res = await this.request('/api/v2/torrents/add', { method: 'POST', body: form });
    const answer = await res.text().catch(() => '');
    if (!res.ok || /^fails/i.test(answer))
      throw new Error('qBittorrent did not accept the torrent');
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

  addTag(hash: string, tag: string): Promise<void> {
    return this.change('addTags', { hashes: hash, tags: tag });
  }

  /** Also removes the tags from qBittorrent's list, since each one belongs to a single torrent. */
  async deleteTags(tags: string[]): Promise<void> {
    if (tags.length > 0) await this.change('deleteTags', { tags: tags.join(',') });
  }

  private async change(action: string, values: Record<string, string>): Promise<void> {
    const post = (name: string) =>
      this.request(`/api/v2/torrents/${name}`, {
        method: 'POST',
        body: new URLSearchParams(values),
      });
    let res = await post(action);
    if (res.status === 404 && OLD_ACTIONS[action]) res = await post(OLD_ACTIONS[action]);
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

  async ping(): Promise<{ ok: boolean; version?: string; error?: string }> {
    try {
      const res = await this.request('/api/v2/app/version');
      if (!res.ok) return { ok: false, error: `qBittorrent did not answer (${res.status})` };
      return { ok: true, version: (await res.text()).trim() };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : undefined };
    }
  }
}
