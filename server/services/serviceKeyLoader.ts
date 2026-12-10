import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { isDockerUnreachable } from './dockerAccess.js';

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
  const match = yaml.match(/^\s*apikey:\s*['"]?([A-Za-z0-9_-]+)['"]?\s*$/m);
  return match ? match[1].trim() : '';
}

export class ServiceKeyLoader {
  private cache: ServiceApiKeys | null = null;
  private loadedAt = 0;
  private dockerReachable = true;
  private dockerTimedOut = false;

  constructor(
    private readonly homeserverRoot: string,
    private readonly dockerComposeProject = 'homeserver'
  ) {}

  private container(service: string): string {
    return `${this.dockerComposeProject}-${service}-1`;
  }

  private readLocalOrDocker(localPath: string, service: string, containerPath: string): string {
    try {
      if (fs.existsSync(localPath)) return fs.readFileSync(localPath, 'utf8');
    } catch {
      // Fall back to the container
    }
    if (!this.dockerReachable) return '';
    try {
      return execFileSync('docker', ['exec', this.container(service), 'cat', containerPath], {
        encoding: 'utf8',
        timeout: 5000,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      // Each call blocks the server, so one timeout or refusal skips the remaining lookups
      const timedOut = (err as NodeJS.ErrnoException).code === 'ETIMEDOUT';
      if (timedOut || isDockerUnreachable(err)) this.dockerReachable = false;
      this.dockerTimedOut = timedOut;
      return '';
    }
  }

  getKeys(forceRefresh = false): ServiceApiKeys {
    const now = Date.now();
    if (this.cache && !forceRefresh) {
      // Without Docker a lookup only reads files, so missing keys can be checked often
      const quickRetry =
        !this.dockerReachable && !this.dockerTimedOut && Object.values(this.cache).some((key) => !key);
      if (now - this.loadedAt < (quickRetry ? 10_000 : 300_000)) return this.cache;
    }
    this.dockerReachable = true;
    this.dockerTimedOut = false;

    let seerrKey = process.env.SEERR_API_KEY || '';
    let jellyfinKey = process.env.JELLYFIN_API_KEY || '';
    const seerrRaw =
      seerrKey && jellyfinKey
        ? ''
        : this.readLocalOrDocker(
            path.join(this.homeserverRoot, 'config', 'seerr', 'settings.json'),
            'seerr',
            '/app/config/settings.json'
          );
    if (seerrRaw) {
      try {
        const parsed = JSON.parse(seerrRaw) as {
          main?: { apiKey?: string };
          jellyfin?: { apiKey?: string };
        };
        if (!seerrKey && parsed.main?.apiKey) seerrKey = parsed.main.apiKey;
        if (!jellyfinKey && parsed.jellyfin?.apiKey) jellyfinKey = parsed.jellyfin.apiKey;
      } catch {
        // Ignore malformed json
      }
    }

    const sonarrKey =
      process.env.SONARR_API_KEY ||
      extractXmlApiKey(
        this.readLocalOrDocker(
          path.join(this.homeserverRoot, 'config', 'sonarr', 'config.xml'),
          'sonarr',
          '/config/config.xml'
        )
      );

    const radarrKey =
      process.env.RADARR_API_KEY ||
      extractXmlApiKey(
        this.readLocalOrDocker(
          path.join(this.homeserverRoot, 'config', 'radarr', 'config.xml'),
          'radarr',
          '/config/config.xml'
        )
      );

    const prowlarrKey =
      process.env.PROWLARR_API_KEY ||
      extractXmlApiKey(
        this.readLocalOrDocker(
          path.join(this.homeserverRoot, 'config', 'prowlarr', 'config.xml'),
          'prowlarr',
          '/config/config.xml'
        )
      );

    const bazarrKey =
      process.env.BAZARR_API_KEY ||
      extractYamlApiKey(
        this.readLocalOrDocker(
          path.join(this.homeserverRoot, 'config', 'bazarr', 'config', 'config.yaml'),
          'bazarr',
          '/config/config/config.yaml'
        )
      );

    this.cache = {
      seerr: seerrKey,
      jellyfin: jellyfinKey,
      sonarr: sonarrKey,
      radarr: radarrKey,
      prowlarr: prowlarrKey,
      bazarr: bazarrKey,
    };
    this.loadedAt = now;
    return this.cache;
  }
}
