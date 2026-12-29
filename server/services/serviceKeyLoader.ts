import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { readApiKeys, ServiceApiKeys } from '../config.js';
import { isDockerUnreachable } from './dockerAccess.js';

const execFileAsync = promisify(execFile);

const FULL_CACHE_TTL_MS = 300_000;
const MISSING_KEY_RETRY_TTL_MS = 10_000;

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

/** A container that does not answer now does not take back the key it gave before. */
function keepKnownKeys(next: ServiceApiKeys, known: ServiceApiKeys): void {
  for (const k of Object.keys(next) as (keyof ServiceApiKeys)[]) {
    if (!next[k] && known[k]) next[k] = known[k];
  }
}

export class ServiceKeyLoader {
  private cache: ServiceApiKeys | null = null;
  private loadedAt = 0;
  private inFlight: Promise<ServiceApiKeys> | null = null;
  private dockerReachable = true;
  /** Counts the changes, so that an answer from before one is not kept. */
  private changes = 0;

  constructor(
    private readonly homeserverRoot: string,
    private readonly dockerComposeProject = 'homeserver',
    /** Keys of services that are off are never looked for. */
    private readonly isOn: (service: keyof ServiceApiKeys) => boolean = () => true,
    private readonly getEnteredKeys: () => ServiceApiKeys = readApiKeys
  ) {}

  /** After a service was added, changed or removed. */
  forget(): void {
    this.changes++;
    this.cache = null;
    this.loadedAt = 0;
    this.inFlight = null;
  }

  /** The key that can be found for a service, also when the service is off. */
  async find(service: keyof ServiceApiKeys): Promise<string> {
    const nothing = { seerr: '', jellyfin: '', sonarr: '', radarr: '', prowlarr: '', bazarr: '' };
    const loader = new ServiceKeyLoader(
      this.homeserverRoot,
      this.dockerComposeProject,
      (other) => other === service || (service === 'jellyfin' && other === 'seerr'),
      () => nothing
    );
    return (await loader.ensureKeys())[service];
  }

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
    const entered = this.getEnteredKeys();
    let { seerr, jellyfin } = entered;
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
      entered.sonarr ||
      extractXmlApiKey(
        this.readLocalFile(path.join(this.homeserverRoot, 'config', 'sonarr', 'config.xml'))
      );

    const radarr =
      entered.radarr ||
      extractXmlApiKey(
        this.readLocalFile(path.join(this.homeserverRoot, 'config', 'radarr', 'config.xml'))
      );

    const prowlarr =
      entered.prowlarr ||
      extractXmlApiKey(
        this.readLocalFile(path.join(this.homeserverRoot, 'config', 'prowlarr', 'config.xml'))
      );

    const bazarr =
      entered.bazarr ||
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
    const { changes } = this;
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

    // Something was changed meanwhile, so this answer is not kept
    if (this.cache !== prev || this.changes !== changes) return next;
    if (prev) keepKnownKeys(next, prev);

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

    const refresh = this.refreshWithDocker(syncKeys).finally(() => {
      if (this.inFlight === refresh) this.inFlight = null;
    });
    this.inFlight = refresh;
    return refresh;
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
