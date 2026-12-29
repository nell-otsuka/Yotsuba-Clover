import { createHash } from 'node:crypto';
import path from 'node:path';
import { readJsonFile, writeJsonFile } from './jsonFile.js';

/** Everything of `.env.example` that can also be set in the app. The rest is needed to start. */
const SERVICE_VARIABLES = [
  'JELLYFIN_URL',
  'JELLYFIN_API_KEY',
  'SEERR_URL',
  'SEERR_API_KEY',
  'SONARR_URL',
  'SONARR_API_KEY',
  'RADARR_URL',
  'RADARR_API_KEY',
  'PROWLARR_URL',
  'PROWLARR_API_KEY',
  'BAZARR_URL',
  'BAZARR_API_KEY',
  'QBIT_URL',
  'QBIT_USERNAME',
  'QBIT_PASSWORD',
  'GLUETUN_URL',
  'GLUETUN_API_KEY',
  'GLUETUN_CONTAINER',
  'QBIT_CONTAINER',
  'SYNCPLAY_SERVER',
  'SYNCPLAY_INSECURE_TLS',
  'ANILIST_CLIENT_ID',
  'ANILIST_CLIENT_SECRET',
  'OPENSUBTITLES_API_KEY',
  'STORAGE_PATH',
] as const;
export type ServiceVariable = (typeof SERVICE_VARIABLES)[number];
export type ServiceValues = Partial<Record<ServiceVariable, string>>;

interface SavedValue {
  value: string;
  /** What `.env` said when this was saved, unreadable. */
  envMark: string;
}

const mark = (value = '') => createHash('sha256').update(value).digest('hex').slice(0, 16);

/**
 * What an admin set in the app instead of in `.env`. Whatever was changed last counts, so editing
 * `.env` afterwards works too. Taking a line out of `.env` changes nothing.
 */
export class ServiceSettingsStore {
  private readonly filePath: string;
  private saved = new Map<string, SavedValue>();

  constructor(
    dataDir: string,
    private readonly env: NodeJS.ProcessEnv = process.env
  ) {
    this.filePath = path.join(dataDir, 'services.json');
    const raw = (readJsonFile(this.filePath) ?? {}) as Record<string, Partial<SavedValue>>;
    for (const name of SERVICE_VARIABLES) {
      const { value, envMark } = raw[name] ?? {};
      if (typeof value === 'string' && envMark && (!env[name] || envMark === mark(env[name]))) {
        this.saved.set(name, { value, envMark });
      }
    }
  }

  get isEmpty(): boolean {
    return this.saved.size === 0;
  }

  read = (name: string): string | undefined => this.saved.get(name)?.value ?? this.env[name];

  save(values: ServiceValues): void {
    const next = new Map(this.saved);
    for (const [name, value] of Object.entries(values)) {
      if (!value && !this.env[name]) next.delete(name);
      else next.set(name, { value, envMark: mark(this.env[name]) });
    }
    writeJsonFile(this.filePath, Object.fromEntries(next));
    this.saved = next;
  }
}
