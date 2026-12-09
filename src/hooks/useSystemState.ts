import { useMemo, useState } from 'react';
import { INITIAL_SERVICES } from '../data/mockData';
import { ServiceHealth } from '../types';
import { NotifyFn } from './useToasts';

const VPN_NODES = [
  { label: 'Zurich, CH', detail: 'Zurich, Switzerland · 212.104.214.167 · Port 56445' },
  { label: 'Frankfurt, DE', detail: 'Frankfurt, Germany · 185.159.157.42 · Port 48192' },
  { label: 'Amsterdam, NL', detail: 'Amsterdam, Netherlands · 194.126.177.18 · Port 52811' },
  { label: 'Stockholm, SE', detail: 'Stockholm, Sweden · 193.138.218.74 · Port 61034' },
];

export function useSystemState(notify: NotifyFn, onVpnRotated?: () => void) {
  const [services, setServices] = useState<ServiceHealth[]>(INITIAL_SERVICES);
  const [vpnIndex, setVpnIndex] = useState(0);
  const [freeSpaceGB, setFreeSpaceGB] = useState(142.6);
  const totalSpaceGB = 476;

  const currentVpn = VPN_NODES[vpnIndex % VPN_NODES.length];
  const allHealthy = useMemo(() => services.every((s) => s.status === 'healthy'), [services]);

  const adjustFreeSpace = (deltaGB: number) => {
    setFreeSpaceGB((gb) => Math.max(10, Math.min(totalSpaceGB, Number((gb + deltaGB).toFixed(1)))));
  };

  const switchVpn = () => {
    const nextIdx = (vpnIndex + 1) % VPN_NODES.length;
    const node = VPN_NODES[nextIdx];
    setVpnIndex(nextIdx);
    setServices((prev) =>
      prev.map((s) => (s.id === 'gluetun' ? { ...s, detail: node.detail } : s))
    );
    onVpnRotated?.();
    notify('Switched ProtonVPN Node', `Connected to ${node.label} · WireGuard MTU 1320`, 'success');
  };

  const scanJellyfin = () => {
    notify(
      'Jellyfin Library Scan Triggered',
      'Scanning Anime, Anime Movies, Movies & TV Shows',
      'success'
    );
  };

  const syncProwlarr = () => {
    notify(
      'Prowlarr Indexers Synced',
      'Nyaa.si, TPB & YTS synced to Sonarr + Radarr (min 5 seeds)',
      'success'
    );
  };

  return {
    services,
    vpnNode: currentVpn.label,
    freeSpaceGB,
    totalSpaceGB,
    allHealthy,
    adjustFreeSpace,
    switchVpn,
    scanJellyfin,
    syncProwlarr,
  };
}
