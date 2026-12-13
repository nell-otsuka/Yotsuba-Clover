import fs from 'node:fs';
import path from 'node:path';

export interface ServerConfig {
  port: number;
  host: string;
  homeserverRoot: string;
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
  gluetunUrl: string;
  gluetunApiKey: string;
  syncplayServer: string;
  syncplayRoom: string;
  anilistClientId: string;
  openSubtitlesApiKey: string;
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

function readSyncplayIniDefaults(iniPath: string): { server: string; room: string } {
  const fallback = { server: 'syncplay.pl:8999', room: 'Watch Party' };
  try {
    if (!iniPath || !fs.existsSync(iniPath)) return fallback;
    const raw = fs.readFileSync(iniPath, 'utf8');
    const hostMatch = raw.match(/^\s*host\s*=\s*(.+)$/m);
    const portMatch = raw.match(/^\s*port\s*=\s*(\d+)$/m);
    const roomMatch = raw.match(/^\s*room\s*=\s*(.+)$/m);
    const host = hostMatch?.[1]?.trim();
    const port = portMatch?.[1]?.trim() || '8999';
    const room = roomMatch?.[1]?.trim();
    return {
      server: host ? `${host}:${port}` : fallback.server,
      room: room || fallback.room,
    };
  } catch {
    return fallback;
  }
}

export function loadConfig(): ServerConfig {
  loadDotEnv();

  const homeserverRoot = process.env.HOMESERVER_ROOT || process.cwd();
  const storagePath = process.env.STORAGE_PATH || homeserverRoot;
  const dockerComposeProject = process.env.DOCKER_COMPOSE_PROJECT || 'homeserver';
  const dataDir =
    process.env.YOTSUBA_DATA_DIR || path.resolve(process.cwd(), 'server', 'data');

  const syncIniPath = process.env.APPDATA
    ? path.join(process.env.APPDATA, 'syncplay.ini')
    : '';
  const syncDefaults = readSyncplayIniDefaults(syncIniPath);

  return {
    port: Number(process.env.PORT || 5176),
    host: process.env.HOST || '0.0.0.0',
    homeserverRoot,
    storagePath,
    dockerComposeProject,
    dataDir,
    jellyfinUrl: (process.env.JELLYFIN_URL || 'http://127.0.0.1:8096').replace(/\/+$/, ''),
    seerrUrl: (process.env.SEERR_URL || 'http://127.0.0.1:5055').replace(/\/+$/, ''),
    sonarrUrl: (process.env.SONARR_URL || 'http://127.0.0.1:8989').replace(/\/+$/, ''),
    radarrUrl: (process.env.RADARR_URL || 'http://127.0.0.1:7878').replace(/\/+$/, ''),
    prowlarrUrl: (process.env.PROWLARR_URL || 'http://127.0.0.1:9696').replace(/\/+$/, ''),
    bazarrUrl: (process.env.BAZARR_URL || 'http://127.0.0.1:6767').replace(/\/+$/, ''),
    qbitUrl: (process.env.QBIT_URL || 'http://127.0.0.1:8080').replace(/\/+$/, ''),
    gluetunUrl: (process.env.GLUETUN_URL || '').trim().replace(/\/+$/, ''),
    gluetunApiKey: (process.env.GLUETUN_API_KEY || '').trim(),
    syncplayServer: process.env.SYNCPLAY_SERVER || syncDefaults.server,
    syncplayRoom: process.env.SYNCPLAY_ROOM || syncDefaults.room,
    anilistClientId: (process.env.ANILIST_CLIENT_ID || '').trim(),
    openSubtitlesApiKey: (process.env.OPENSUBTITLES_API_KEY || '').trim(),
  };
}
