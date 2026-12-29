import { readServices, ServiceApiKeys, ServerConfig, withScheme } from '../config.js';
import type {
  ServiceSettingsStore,
  ServiceValues,
  ServiceVariable,
} from '../store/serviceSettingsStore.js';
import type { SessionRecord } from '../types.js';
import { JellyfinClient } from './jellyfinClient.js';
import { checkService, isServiceAt, ServiceEntry, ServiceId } from './serviceChecks.js';
import type { ServiceKeyLoader } from './serviceKeyLoader.js';
import { parseSyncplayAddress } from './syncplayBridge.js';

const FIND_TIMEOUT_MS = 2000;

export type ServiceField =
  'address' | 'apiKey' | 'username' | 'password' | 'container' | 'secondContainer' | 'insecure';

/** Which variable holds each field. The first one turns the service on. */
const FIELDS: Record<ServiceId, [ServiceField, ServiceVariable][]> = {
  jellyfin: [
    ['address', 'JELLYFIN_URL'],
    ['apiKey', 'JELLYFIN_API_KEY'],
  ],
  seerr: [
    ['address', 'SEERR_URL'],
    ['apiKey', 'SEERR_API_KEY'],
  ],
  sonarr: [
    ['address', 'SONARR_URL'],
    ['apiKey', 'SONARR_API_KEY'],
  ],
  radarr: [
    ['address', 'RADARR_URL'],
    ['apiKey', 'RADARR_API_KEY'],
  ],
  prowlarr: [
    ['address', 'PROWLARR_URL'],
    ['apiKey', 'PROWLARR_API_KEY'],
  ],
  bazarr: [
    ['address', 'BAZARR_URL'],
    ['apiKey', 'BAZARR_API_KEY'],
  ],
  qbit: [
    ['address', 'QBIT_URL'],
    ['username', 'QBIT_USERNAME'],
    ['password', 'QBIT_PASSWORD'],
  ],
  gluetun: [
    ['address', 'GLUETUN_URL'],
    ['apiKey', 'GLUETUN_API_KEY'],
    ['container', 'GLUETUN_CONTAINER'],
    ['secondContainer', 'QBIT_CONTAINER'],
  ],
  syncplay: [
    ['address', 'SYNCPLAY_SERVER'],
    ['insecure', 'SYNCPLAY_INSECURE_TLS'],
  ],
  anilist: [
    ['username', 'ANILIST_CLIENT_ID'],
    ['password', 'ANILIST_CLIENT_SECRET'],
  ],
  opensubtitles: [['apiKey', 'OPENSUBTITLES_API_KEY']],
  storage: [['address', 'STORAGE_PATH']],
};
const SERVICE_IDS = Object.keys(FIELDS) as ServiceId[];

const SECRETS: ServiceField[] = ['apiKey', 'password'];
/** Services with an address that is not a web page. */
const PLAIN_ADDRESS: ServiceId[] = ['syncplay', 'storage'];
const DEFAULT_PORTS: Partial<Record<ServiceId, number>> = {
  jellyfin: 8096,
  seerr: 5055,
  sonarr: 8989,
  radarr: 7878,
  prowlarr: 9696,
  bazarr: 6767,
  qbit: 8080,
};
/** Names of the container a service often runs in, where that is not its id. */
const CONTAINER_NAMES: Partial<Record<ServiceId, string[]>> = {
  qbit: ['qbittorrent', 'gluetun'],
  seerr: ['seerr', 'jellyseerr', 'overseerr'],
};
const CONTAINER = /^[\w][\w.-]{0,100}$/;

export interface ServiceState {
  id: ServiceId;
  isOn: boolean;
  /** Works without being set up here, so there is nothing to remove. */
  isFound?: boolean;
  /** Secrets only say whether there is one, and whether it was found without entering it. */
  fields: Partial<Record<ServiceField, string>>;
}

export interface FoundService {
  id: ServiceId;
  address: string;
  /** Still needs a key or a password. */
  needsMore: boolean;
}

/** Adds http:// when it is missing, and refuses what cannot be an address. */
function cleanUrl(typed: string): string {
  const url = withScheme(typed);
  if (!URL.canParse(url)) throw new Error('This is not an address');
  const { username, password, search, hash } = new URL(url);
  if (username || password || search || hash) {
    throw new Error('Enter only the address, like http://my-server:8989');
  }
  return url.replace(/\/+$/, '');
}

/** Adds, checks, changes and removes the services of this host while the server runs. */
export class ServiceSetup {
  constructor(
    /** Changed in place, so everything that reads it follows at once. */
    private readonly config: ServerConfig,
    private readonly store: ServiceSettingsStore,
    private readonly keyLoader: ServiceKeyLoader,
    private readonly onChanged: () => void,
    /** Whether Gluetun answers, also when it was never set up here. */
    private readonly hasVpn: () => Promise<boolean>
  ) {
    if (!store.isEmpty) this.apply();
  }

  isService(id: string): id is ServiceId {
    return Object.hasOwn(FIELDS, id);
  }

  async list(): Promise<ServiceState[]> {
    const [keys, isVpnFound] = await Promise.all([
      this.keyLoader.ensureKeys(),
      this.isOn('gluetun') ? false : this.hasVpn(),
    ]);
    return SERVICE_IDS.map((id) => {
      const fields: ServiceState['fields'] = {};
      for (const [field, variable] of FIELDS[id]) {
        const value = (this.store.read(variable) ?? '').trim();
        if (!SECRETS.includes(field)) fields[field] = value;
        else fields[field] = value ? 'set' : this.keyOf(keys, id) ? 'found' : '';
      }
      if (id === 'jellyfin') fields.address = this.config.jellyfinUrl;
      if (id === 'gluetun' && isVpnFound) return { id, isOn: true, isFound: true, fields };
      return { id, isOn: this.isOn(id), fields };
    });
  }

  /**
   * Tries what was entered and keeps it when it works. Secrets left out stay as they are, and null
   * forgets one. Without an admin this is the first setup of Jellyfin. A saved key is not sent then, since
   * anyone could have typed the address.
   */
  async save(
    id: ServiceId,
    typed: Partial<Record<ServiceField, unknown>>,
    admin?: Pick<SessionRecord, 'userId' | 'jellyfinToken'>
  ): Promise<void> {
    const values = this.collectTypedValues(id, typed);
    const variables = Object.fromEntries(FIELDS[id]) as Partial<
      Record<ServiceField, ServiceVariable>
    >;
    this.validateServiceValues(id, values, variables.address);
    const entry = await this.buildServiceEntry(id, values, variables);
    const isFirstSetup = id === 'jellyfin' && !admin;
    await checkService(id, isFirstSetup ? { ...entry, apiKey: values.JELLYFIN_API_KEY ?? '' } : entry);
    if (id === 'jellyfin' && admin) {
      await this.verifyJellyfinAccount(entry, admin);
    }
    this.keep(values);
  }

  private collectTypedValues(
    id: ServiceId,
    typed: Partial<Record<ServiceField, unknown>>
  ): ServiceValues {
    const values: ServiceValues = {};
    for (const [field, variable] of FIELDS[id]) {
      const value = typed[field];
      if (value === null && SECRETS.includes(field)) values[variable] = '';
      if (typeof value !== 'string' || value.length > 500) continue;
      const text = field === 'password' ? value : value.trim();
      if (!text && SECRETS.includes(field)) continue;
      values[variable] = text;
    }
    return values;
  }

  private validateServiceValues(
    id: ServiceId,
    values: ServiceValues,
    addressVar?: ServiceVariable
  ): void {
    if (addressVar && values[addressVar] && !PLAIN_ADDRESS.includes(id)) {
      values[addressVar] = cleanUrl(values[addressVar]);
    }
    if (id === 'syncplay' && !parseSyncplayAddress(values.SYNCPLAY_SERVER ?? '')) {
      throw new Error('Enter an address like syncplay.example.com:8999');
    }
    for (const name of [values.GLUETUN_CONTAINER, values.QBIT_CONTAINER]) {
      if (name && !CONTAINER.test(name)) throw new Error('This is not the name of a container');
    }
  }

  private async buildServiceEntry(
    id: ServiceId,
    values: ServiceValues,
    variables: Partial<Record<ServiceField, ServiceVariable>>
  ): Promise<ServiceEntry> {
    const read = (variable?: ServiceVariable) =>
      variable ? (values[variable] ?? this.store.read(variable) ?? '').trim() : '';
    const [firstField, firstVariable] = FIELDS[id][0];
    if (!read(firstVariable) && id !== 'gluetun') {
      throw new Error(firstField === 'address' ? 'Enter the address' : 'Enter what is missing');
    }
    const passwordVar = variables.password;
    return {
      address: read(variables.address),
      apiKey: read(variables.apiKey) || (await this.findKey(id)),
      username: read(variables.username) || (id === 'qbit' ? 'admin' : ''),
      password: passwordVar ? (values[passwordVar] ?? this.store.read(passwordVar) ?? '') : '',
    };
  }

  private async verifyJellyfinAccount(
    entry: ServiceEntry,
    admin: Pick<SessionRecord, 'userId' | 'jellyfinToken'>
  ): Promise<void> {
    // With another Jellyfin, nobody could sign in with the accounts that are used here
    const user = new JellyfinClient(entry.address).getUser(admin.userId, admin.jellyfinToken);
    await user.catch(() => {
      throw new Error('This is another Jellyfin, without your account');
    });
  }

  /** Turns a service off. Its key and login are forgotten too. */
  remove(id: ServiceId): void {
    if (id === 'jellyfin') throw new Error('Yotsuba needs Jellyfin');
    this.keep(Object.fromEntries(FIELDS[id].map(([, variable]) => [variable, ''])));
  }

  /** Services that run nearby: those that are not in use yet, or the ones that are asked for. */
  async find(
    ids: ServiceId[] = SERVICE_IDS.filter((id) => !this.isOn(id))
  ): Promise<FoundService[]> {
    const jellyfinHost = new URL(this.config.jellyfinUrl).hostname;
    const found = await Promise.all(
      ids.map(async (id): Promise<FoundService | null> => {
        const port = DEFAULT_PORTS[id];
        if (!port) return null;
        const hosts = new Set([
          jellyfinHost,
          '127.0.0.1',
          ...(CONTAINER_NAMES[id] ?? [id]),
          'host.docker.internal',
        ]);
        const addresses = [...hosts].map((host) => `http://${host}:${port}`);
        const answers = await Promise.all(
          addresses.map((address) => isServiceAt(id, address, FIND_TIMEOUT_MS))
        );
        const address = addresses[answers.indexOf(true)];
        if (!address) return null;
        const works = await checkService(id, {
          address,
          apiKey: await this.findKey(id),
          username: '',
          password: '',
        }).then(
          () => true,
          () => false
        );
        return { id, address, needsMore: !works };
      })
    );
    return found.filter((service) => service !== null);
  }

  private isOn(id: ServiceId): boolean {
    if (id === 'jellyfin') return true;
    return Boolean(this.store.read(FIELDS[id][0][1])?.trim());
  }

  private keyOf(keys: ServiceApiKeys, id: ServiceId): string {
    return id in keys ? keys[id as keyof ServiceApiKeys] : '';
  }

  private async findKey(id: ServiceId): Promise<string> {
    const { apiKeys } = this.config;
    return id in apiKeys ? this.keyLoader.find(id as keyof ServiceApiKeys) : '';
  }

  private keep(values: ServiceValues): void {
    this.store.save(values);
    this.apply();
    this.onChanged();
  }

  private apply(): void {
    Object.assign(this.config, readServices(this.store.read));
  }
}
