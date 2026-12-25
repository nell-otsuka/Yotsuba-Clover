import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { isDockerUnreachable } from './dockerAccess.js';

const execFileAsync = promisify(execFile);

const FULL_CACHE_TTL_MS = 300_000;
const MISSING_KEY_RETRY_TTL_MS = 10_000;

export interface ServiceApiKeys {
  seerr: string;
  jellyfin: string;
  sonarr: string;
  radarr: string;
  prowlarr: string;
  bazarr: string;
}

export function extractXmlApiKey(xml: string): string {
  const match = xml.match(/<ApiKey>([^<]+)<\/ApiKey>/i);
  return match ? match[1].trim() : '';
}

export function extractYamlApiKey(yaml: string): string {
  const lines = yaml.split(/\r?\n/);
  let inAuth = false;
  for (const line of lines) {
    if (/^auth:\s*(?:#.*)?$/.test(line)) {
      inAuth = true;
      continue;
    }
    if (!inAuth) continue;
    if (/^\s*(?:#.*)?$/.test(line)) continue;
    if (!/^\s+/.test(line)) break;
    const match = line.match(/^\s+apikey:\s*['"]?([A-Za-z0-9_-]+)['"]?\s*(?:#.*)?$/);
    if (match) return match[1].trim();
  }
  return '';
}

function parseSeerrSettings(raw: string): { seerr: string; jellyfin: string } {
  try {
    const parsed = JSON.parse(raw) as {
      main?: { apiKey?: string };
      jellyfin?: { apiKey?: string };
    };
    return {
      seerr: parsed.main?.apiKey || '',
      jellyfin: parsed.jellyfin?.apiKey || '',
    };
  } catch {
    return { seerr: '', jellyfin: '' };
  }
}

export class ServiceKeyLoader {
  private cache: ServiceApiKeys | null = null;
  private loadedAt = 0;
  private inFlight: Promise<ServiceApiKeys> | null = null;
  private dockerReachable = true;

  constructor(
    private readonly homeserverRoot: string,
    private readonly dockerComposeProject = 'homeserver',
    /** Keys of services that are off are never looked for. */
    private readonly isOn: (service: keyof ServiceApiKeys) => boolean = () => true
  ) {}

  /** Jellyfin's own key can only be found through Seerr. */
  private isMissing(keys: ServiceApiKeys, service: keyof ServiceApiKeys): boolean {
    return !keys[service] && this.isOn(service === 'jellyfin' ? 'seerr' : service);
  }

  private isComplete(keys: ServiceApiKeys): boolean {
    return (Object.keys(keys) as (keyof ServiceApiKeys)[]).every((s) => !this.isMissing(keys, s));
  }

  private container(service: string): string {
    return `${this.dockerComposeProject}-${service}-1`;
  }

  private isStale(now = Date.now()): boolean {
    if (!this.cache) return true;
    const ttl = this.isComplete(this.cache) ? FULL_CACHE_TTL_MS : MISSING_KEY_RETRY_TTL_MS;
    return now - this.loadedAt >= ttl;
  }

  private readLocalFile(localPath: string): string {
    try {
      if (fs.existsSync(localPath)) return fs.readFileSync(localPath, 'utf8');
    } catch {
      // Fall back to the container
    }
    return '';
  }

  private async readDocker(service: string, containerPath: string): Promise<string> {
    if (!this.dockerReachable) return '';
    try {
      const { stdout } = await execFileAsync(
        'docker',
        ['exec', this.container(service), 'cat', containerPath],
        { encoding: 'utf8', timeout: 5000 }
      );
      return stdout;
    } catch (err) {
      if (isDockerUnreachable(err)) this.dockerReachable = false;
      return '';
    }
  }

  private loadSync(): ServiceApiKeys {
    let seerr = process.env.SEERR_API_KEY || '';
    let jellyfin = process.env.JELLYFIN_API_KEY || '';
    if (!seerr || !jellyfin) {
      const seerrRaw = this.readLocalFile(
        path.join(this.homeserverRoot, 'config', 'seerr', 'settings.json')
      );
      if (seerrRaw) {
        const parsed = parseSeerrSettings(seerrRaw);
        if (!seerr) seerr = parsed.seerr;
        if (!jellyfin) jellyfin = parsed.jellyfin;
      }
    }

    const sonarr =
      process.env.SONARR_API_KEY ||
      extractXmlApiKey(
        this.readLocalFile(path.join(this.homeserverRoot, 'config', 'sonarr', 'config.xml'))
      );

    const radarr =
      process.env.RADARR_API_KEY ||
      extractXmlApiKey(
        this.readLocalFile(path.join(this.homeserverRoot, 'config', 'radarr', 'config.xml'))
      );

    const prowlarr =
      process.env.PROWLARR_API_KEY ||
      extractXmlApiKey(
        this.readLocalFile(path.join(this.homeserverRoot, 'config', 'prowlarr', 'config.xml'))
      );

    const bazarr =
      process.env.BAZARR_API_KEY ||
      extractYamlApiKey(
        this.readLocalFile(
          path.join(this.homeserverRoot, 'config', 'bazarr', 'config', 'config.yaml')
        )
      );

    return {
      seerr: this.isOn('seerr') ? seerr : '',
      jellyfin,
      sonarr: this.isOn('sonarr') ? sonarr : '',
      radarr: this.isOn('radarr') ? radarr : '',
      prowlarr: this.isOn('prowlarr') ? prowlarr : '',
      bazarr: this.isOn('bazarr') ? bazarr : '',
    };
  }

  private async refreshWithDocker(base: ServiceApiKeys): Promise<ServiceApiKeys> {
    this.dockerReachable = true;
    const prev = this.cache;
    const next: ServiceApiKeys = { ...base };

    if (this.isMissing(next, 'seerr') || this.isMissing(next, 'jellyfin')) {
      const seerrRaw = await this.readDocker('seerr', '/app/config/settings.json');
      if (seerrRaw) {
        const parsed = parseSeerrSettings(seerrRaw);
        if (!next.seerr) next.seerr = parsed.seerr;
        if (!next.jellyfin) next.jellyfin = parsed.jellyfin;
      }
    }

    if (this.isMissing(next, 'sonarr')) {
      next.sonarr = extractXmlApiKey(await this.readDocker('sonarr', '/config/config.xml'));
    }

    if (this.isMissing(next, 'radarr')) {
      next.radarr = extractXmlApiKey(await this.readDocker('radarr', '/config/config.xml'));
    }

    if (this.isMissing(next, 'prowlarr')) {
      next.prowlarr = extractXmlApiKey(await this.readDocker('prowlarr', '/config/config.xml'));
    }

    if (this.isMissing(next, 'bazarr')) {
      next.bazarr = extractYamlApiKey(
        await this.readDocker('bazarr', '/config/config/config.yaml')
      );
    }

    if (prev) {
      for (const k of Object.keys(next) as (keyof ServiceApiKeys)[]) {
        if (!next[k] && prev[k]) next[k] = prev[k];
      }
    }

    this.cache = next;
    this.loadedAt = Date.now();
    return next;
  }

  ensureKeys(forceRefresh = false): Promise<ServiceApiKeys> {
    if (this.inFlight) return this.inFlight;
    if (!forceRefresh && this.cache && !this.isStale()) return Promise.resolve(this.cache);

    const syncKeys = this.loadSync();
    if (this.isComplete(syncKeys)) {
      this.cache = syncKeys;
      this.loadedAt = Date.now();
      return Promise.resolve(syncKeys);
    }

    this.inFlight = this.refreshWithDocker(syncKeys).finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  getKeys(forceRefresh = false): ServiceApiKeys {
    if (!forceRefresh && this.cache && !this.isStale()) return this.cache;

    if (!this.cache || forceRefresh) {
      const syncKeys = this.loadSync();
      if (this.isComplete(syncKeys)) {
        this.cache = syncKeys;
        this.loadedAt = Date.now();
        return syncKeys;
      }
      if (!this.cache) {
        this.cache = syncKeys;
        this.loadedAt = 0;
      }
    }

    if (!this.inFlight) {
      void this.ensureKeys(forceRefresh);
    }
    return this.cache!;
  }
}
