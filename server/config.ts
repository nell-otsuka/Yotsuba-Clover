import fs from 'node:fs';
import path from 'node:path';
import { QbitLogin } from './services/qbitClient.js';

export interface ServerConfig {
  port: number;
  host: string;
  homeserverRoot: string;
  /** Blank when Sonarr and Radarr should tell the free space. */
  storagePath: string;
  dockerComposeProject: string;
  dataDir: string;
  jellyfinUrl: string;
  seerrUrl: string;
  sonarrUrl: string;
  radarrUrl: string;
  prowlarrUrl: string;
  bazarrUrl: string;
  qbitUrl: string;
  qbitLogin: QbitLogin;
  gluetunUrl: string;
  gluetunApiKey: string;
  gluetunContainer: string;
  qbitContainer: string;
  syncplayServer: string;
  anilistClientId: string;
  /** Blank when people can only connect with a copied token. */
  anilistClientSecret: string;
  openSubtitlesApiKey: string;
}

/** Services a host can leave out. One without an address is off, and the app hides what needs it. */
export type OptionalService =
  | 'seerr'
  | 'sonarr'
  | 'radarr'
  | 'prowlarr'
  | 'bazarr'
  | 'qbit'
  | 'syncplay'
  | 'anilist';

export function listServices(config: ServerConfig): OptionalService[] {
  const settings: Record<OptionalService, string> = {
    seerr: config.seerrUrl,
    sonarr: config.sonarrUrl,
    radarr: config.radarrUrl,
    prowlarr: config.prowlarrUrl,
    bazarr: config.bazarrUrl,
    qbit: config.qbitUrl,
    syncplay: config.syncplayServer,
    anilist: config.anilistClientId,
  };
  return (Object.keys(settings) as OptionalService[]).filter((service) => settings[service]);
}

function readUrl(name: string): string {
  return (process.env[name] || '').trim().replace(/\/+$/, '');
}

/** Zero-dependency .env loader (does not overwrite existing environment variables). */
export function loadDotEnv(envFilePath = path.resolve(process.cwd(), '.env')): void {
  try {
    if (!fs.existsSync(envFilePath)) return;
    const content = fs.readFileSync(envFilePath, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && !(key in process.env)) {
        process.env[key] = val;
      }
    }
  } catch {
    // Optional .env file
  }
}

export function loadConfig(): ServerConfig {
  loadDotEnv();

  const rawPort = process.env.PORT;
  const port = rawPort === undefined || rawPort === '' ? 5175 : Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT: ${rawPort}`);
  }

  const homeserverRoot = process.env.HOMESERVER_ROOT || process.cwd();
  const storagePath = process.env.STORAGE_PATH || '';
  const dockerComposeProject = process.env.DOCKER_COMPOSE_PROJECT || 'homeserver';
  const dataDir = path.resolve(
    process.env.YOTSUBA_DATA_DIR || path.resolve(process.cwd(), 'server', 'data')
  );

  return {
    port,
    host: process.env.HOST || '0.0.0.0',
    homeserverRoot,
    storagePath,
    dockerComposeProject,
    dataDir,
    jellyfinUrl: readUrl('JELLYFIN_URL') || 'http://127.0.0.1:8096',
    seerrUrl: readUrl('SEERR_URL'),
    sonarrUrl: readUrl('SONARR_URL'),
    radarrUrl: readUrl('RADARR_URL'),
    prowlarrUrl: readUrl('PROWLARR_URL'),
    bazarrUrl: readUrl('BAZARR_URL'),
    qbitUrl: readUrl('QBIT_URL'),
    qbitLogin: {
      username: process.env.QBIT_USERNAME?.trim() || 'admin',
      password: process.env.QBIT_PASSWORD || '',
    },
    gluetunUrl: readUrl('GLUETUN_URL'),
    gluetunApiKey: (process.env.GLUETUN_API_KEY || '').trim(),
    gluetunContainer: process.env.GLUETUN_CONTAINER?.trim() || `${dockerComposeProject}-gluetun-1`,
    qbitContainer: process.env.QBIT_CONTAINER?.trim() || `${dockerComposeProject}-qbittorrent-1`,
    syncplayServer: (process.env.SYNCPLAY_SERVER || '').trim(),
    anilistClientId: (process.env.ANILIST_CLIENT_ID || '').trim(),
    anilistClientSecret: (process.env.ANILIST_CLIENT_SECRET || '').trim(),
    openSubtitlesApiKey: (process.env.OPENSUBTITLES_API_KEY || '').trim(),
  };
}
