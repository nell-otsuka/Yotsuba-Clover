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
  /** Accepts self-signed certificates of a Syncplay server. */
  syncplayInsecureTls: boolean;
  /** Only the keys that were entered. The others are looked for. */
  apiKeys: ServiceApiKeys;
}

export interface ServiceApiKeys {
  seerr: string;
  jellyfin: string;
  sonarr: string;
  radarr: string;
  prowlarr: string;
  bazarr: string;
}

type ReadVariable = (name: string) => string | undefined;
const readEnv: ReadVariable = (name) => process.env[name];

/** Services a host can leave out. One without an address is off, and the app hides what needs it. */
export type OptionalService =
  'seerr' | 'sonarr' | 'radarr' | 'prowlarr' | 'bazarr' | 'qbit' | 'syncplay' | 'anilist';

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

export function readApiKeys(read: ReadVariable = readEnv): ServiceApiKeys {
  const key = (name: string) => (read(`${name}_API_KEY`) || '').trim();
  return {
    seerr: key('SEERR'),
    jellyfin: key('JELLYFIN'),
    sonarr: key('SONARR'),
    radarr: key('RADARR'),
    prowlarr: key('PROWLARR'),
    bazarr: key('BAZARR'),
  };
}

/** People write addresses like `my-server:8096`, too. */
export function withScheme(address: string): string {
  return !address || /^https?:\/\//i.test(address) ? address : `http://${address}`;
}

/** Everything that can change while the server runs. */
export function readServices(read: ReadVariable = readEnv) {
  const text = (name: string) => (read(name) || '').trim();
  const url = (name: string) => withScheme(text(name)).replace(/\/+$/, '');
  const dockerComposeProject = process.env.DOCKER_COMPOSE_PROJECT || 'homeserver';
  return {
    storagePath: text('STORAGE_PATH'),
    jellyfinUrl: url('JELLYFIN_URL') || 'http://127.0.0.1:8096',
    seerrUrl: url('SEERR_URL'),
    sonarrUrl: url('SONARR_URL'),
    radarrUrl: url('RADARR_URL'),
    prowlarrUrl: url('PROWLARR_URL'),
    bazarrUrl: url('BAZARR_URL'),
    qbitUrl: url('QBIT_URL'),
    qbitLogin: {
      username: text('QBIT_USERNAME') || 'admin',
      password: read('QBIT_PASSWORD') || '',
    },
    gluetunUrl: url('GLUETUN_URL'),
    gluetunApiKey: text('GLUETUN_API_KEY'),
    gluetunContainer: text('GLUETUN_CONTAINER') || `${dockerComposeProject}-gluetun-1`,
    qbitContainer: text('QBIT_CONTAINER') || `${dockerComposeProject}-qbittorrent-1`,
    syncplayServer: text('SYNCPLAY_SERVER'),
    syncplayInsecureTls: text('SYNCPLAY_INSECURE_TLS') === 'true',
    anilistClientId: text('ANILIST_CLIENT_ID'),
    anilistClientSecret: text('ANILIST_CLIENT_SECRET'),
    openSubtitlesApiKey: text('OPENSUBTITLES_API_KEY'),
    apiKeys: readApiKeys(read),
  };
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
  const dockerComposeProject = process.env.DOCKER_COMPOSE_PROJECT || 'homeserver';
  const dataDir = path.resolve(
    process.env.YOTSUBA_DATA_DIR || path.resolve(process.cwd(), 'server', 'data')
  );

  return {
    port,
    host: process.env.HOST || '0.0.0.0',
    homeserverRoot,
    dockerComposeProject,
    dataDir,
    ...readServices(),
  };
}
