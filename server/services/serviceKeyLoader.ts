import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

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

function readLocalOrDocker(localPath: string, container: string, containerPath: string): string {
  try {
    if (fs.existsSync(localPath)) {
      return fs.readFileSync(localPath, 'utf8');
    }
  } catch {
    // Fallback to docker exec
  }
  try {
    return execFileSync('docker', ['exec', container, 'cat', containerPath], {
      encoding: 'utf8',
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return '';
  }
}

export class ServiceKeyLoader {
  private cache: ServiceApiKeys | null = null;
  private loadedAt = 0;

  constructor(
    private readonly homeserverRoot: string,
    private readonly dockerComposeProject = 'homeserver'
  ) {}

  private container(service: string): string {
    return `${this.dockerComposeProject}-${service}-1`;
  }

  getKeys(forceRefresh = false): ServiceApiKeys {
    const now = Date.now();
    if (this.cache && !forceRefresh && now - this.loadedAt < 300_000) {
      return this.cache;
    }

    const seerrRaw = readLocalOrDocker(
      path.join(this.homeserverRoot, 'config', 'seerr', 'settings.json'),
      this.container('seerr'),
      '/app/config/settings.json'
    );
    let seerrKey = process.env.SEERR_API_KEY || '';
    let jellyfinKey = process.env.JELLYFIN_API_KEY || '';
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
        readLocalOrDocker(
          path.join(this.homeserverRoot, 'config', 'sonarr', 'config.xml'),
          this.container('sonarr'),
          '/config/config.xml'
        )
      );

    const radarrKey =
      process.env.RADARR_API_KEY ||
      extractXmlApiKey(
        readLocalOrDocker(
          path.join(this.homeserverRoot, 'config', 'radarr', 'config.xml'),
          this.container('radarr'),
          '/config/config.xml'
        )
      );

    const prowlarrKey =
      process.env.PROWLARR_API_KEY ||
      extractXmlApiKey(
        readLocalOrDocker(
          path.join(this.homeserverRoot, 'config', 'prowlarr', 'config.xml'),
          this.container('prowlarr'),
          '/config/config.xml'
        )
      );

    const bazarrKey =
      process.env.BAZARR_API_KEY ||
      extractYamlApiKey(
        readLocalOrDocker(
          path.join(this.homeserverRoot, 'config', 'bazarr', 'config', 'config.yaml'),
          this.container('bazarr'),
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
