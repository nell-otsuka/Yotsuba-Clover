import type { ServiceField, ServiceId } from '../../api/settingsApi';

interface FieldInfo {
  id: ServiceField;
  label: string;
  placeholder?: string;
  isSecret?: boolean;
  isToggle?: boolean;
  isOptional?: boolean;
}

export interface ServiceInfo {
  name: string;
  /** What it is needed for. */
  use: string;
  fields: FieldInfo[];
  /** Where to find what has to be entered. */
  hint?: string;
}

const address = (port: number): FieldInfo => ({
  id: 'address',
  label: 'Address',
  placeholder: `http://my-server:${port}`,
});
const apiKey: FieldInfo = { id: 'apiKey', label: 'API Key', isSecret: true };

/** In the order they are shown. */
export const SERVICE_INFO: Record<ServiceId, ServiceInfo> = {
  jellyfin: {
    name: 'Jellyfin',
    use: 'Your library',
    fields: [address(8096), { ...apiKey, isOptional: true }],
    hint: 'With an API key, new downloads show up right away. Jellyfin has it under Dashboard, API Keys.',
  },
  seerr: {
    name: 'Seerr',
    use: 'Discover new titles',
    fields: [address(5055), apiKey],
    hint: 'Seerr has the key under Settings, General.',
  },
  sonarr: {
    name: 'Sonarr',
    use: 'TV shows and anime',
    fields: [address(8989), apiKey],
    hint: 'Sonarr has the key under Settings, General.',
  },
  radarr: {
    name: 'Radarr',
    use: 'Movies',
    fields: [address(7878), apiKey],
    hint: 'Radarr has the key under Settings, General.',
  },
  prowlarr: {
    name: 'Prowlarr',
    use: 'Searches for releases',
    fields: [address(9696), apiKey],
    hint: 'Prowlarr has the key under Settings, General.',
  },
  qbit: {
    name: 'qBittorrent',
    use: 'Downloads',
    fields: [
      address(8080),
      { id: 'username', label: 'Username', placeholder: 'admin', isOptional: true },
      { id: 'password', label: 'Password', isSecret: true, isOptional: true },
    ],
    hint: 'The login is only needed when qBittorrent asks for one.',
  },
  bazarr: {
    name: 'Bazarr',
    use: 'Subtitles',
    fields: [address(6767), apiKey],
    hint: 'Bazarr has the key under Settings, General.',
  },
  opensubtitles: {
    name: 'OpenSubtitles',
    use: 'More subtitles for Bazarr',
    fields: [
      { id: 'username', label: 'Username' },
      { id: 'password', label: 'Password', isSecret: true },
      { ...apiKey, label: 'App Key', isOptional: true },
    ],
    hint: 'Free on OpenSubtitles.com. With an app key, made there under API Consumers, a login is checked before it is saved.',
  },
  syncplay: {
    name: 'Syncplay',
    use: 'Watching together',
    fields: [
      { id: 'address', label: 'Address', placeholder: 'syncplay.pl:8999' },
      { id: 'insecure', label: 'Accept Self-Signed Certificates', isToggle: true },
    ],
    hint: 'syncplay.pl:8999 is a free public server.',
  },
  anilist: {
    name: 'AniList',
    use: 'Anime lists',
    fields: [
      { id: 'username', label: 'Client ID' },
      { id: 'password', label: 'Client Secret', isSecret: true, isOptional: true },
    ],
    hint: 'AniList shows both once the redirect URL is saved there.',
  },
  gluetun: {
    name: 'Gluetun',
    use: 'VPN for downloads',
    fields: [
      { ...address(8000), isOptional: true },
      { ...apiKey, isOptional: true },
      { id: 'container', label: 'Gluetun Container', isOptional: true },
      { id: 'secondContainer', label: 'qBittorrent Container', isOptional: true },
    ],
    hint: 'Only needed when Yotsuba cannot find it through Docker.',
  },
};

export const SERVICE_ORDER = Object.keys(SERVICE_INFO) as ServiceId[];

export const withoutScheme = (address: string) => address.replace(/^https?:\/\//, '');
