import fs from 'node:fs';
import path from 'node:path';

export interface ServerConfig {
  port: number;
  host: string;
  homeserverRoot: string;
  dataDir: string;
  jellyfinUrl: string;
  seerrUrl: string;
  sonarrUrl: string;
  radarrUrl: string;
  prowlarrUrl: string;
  bazarrUrl: string;
  qbitUrl: string;
  syncplayServer: string;
  syncplayRoom: string;
  defaultMpvPath: string;
  defaultSyncplayPath: string;
}

function readSyncplayIniDefaults(iniPath: string): { server: string; room: string } {
  const fallback = { server: 'syncplay.example.ts.net:8999', room: 'Watch Party' };
  try {
    if (!fs.existsSync(iniPath)) return fallback;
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
  const homeserverRoot = process.env.HOMESERVER_ROOT || 'C:\\media-server';
  const dataDir =
    process.env.MIERU_DATA_DIR || path.resolve(process.cwd(), 'server', 'data');

  const syncIniPath = path.join(
    process.env.APPDATA || '',
    'syncplay.ini'
  );
  const syncDefaults = readSyncplayIniDefaults(syncIniPath);

  return {
    port: Number(process.env.PORT || 5176),
    host: process.env.HOST || '0.0.0.0',
    homeserverRoot,
    dataDir,
    jellyfinUrl: (process.env.JELLYFIN_URL || 'http://127.0.0.1:8096').replace(/\/+$/, ''),
    seerrUrl: (process.env.SEERR_URL || 'http://127.0.0.1:5055').replace(/\/+$/, ''),
    sonarrUrl: (process.env.SONARR_URL || 'http://127.0.0.1:8989').replace(/\/+$/, ''),
    radarrUrl: (process.env.RADARR_URL || 'http://127.0.0.1:7878').replace(/\/+$/, ''),
    prowlarrUrl: (process.env.PROWLARR_URL || 'http://127.0.0.1:9696').replace(/\/+$/, ''),
    bazarrUrl: (process.env.BAZARR_URL || 'http://127.0.0.1:6767').replace(/\/+$/, ''),
    qbitUrl: (process.env.QBIT_URL || 'http://127.0.0.1:8080').replace(/\/+$/, ''),
    syncplayServer: process.env.SYNCPLAY_SERVER || syncDefaults.server,
    syncplayRoom: process.env.SYNCPLAY_ROOM || syncDefaults.room,
    defaultMpvPath:
      process.env.DEFAULT_MPV_PATH ||
      'C:\\Tools\\MPV\\mpv.exe',
    defaultSyncplayPath:
      process.env.DEFAULT_SYNCPLAY_PATH ||
      'C:\\Tools\\Syncplay\\Syncplay.exe',
  };
}
