import { useCallback, useEffect, useMemo, useState } from 'react';
import { systemApi } from '../api/arrApi';
import { ServiceHealth, UserAccount } from '../types';
import { canViewAdminPages } from '../utils/roles';
import { NotifyFn } from './useToasts';

export function useSystemState(
  notify: NotifyFn,
  currentUser: UserAccount | null,
  onAfterScan?: () => void
) {
  const canViewAdmin = canViewAdminPages(currentUser?.role);
  const [services, setServices] = useState<ServiceHealth[]>([]);
  const [vpnNode, setVpnNode] = useState('ProtonVPN');
  const [canSwitchVpn, setCanSwitchVpn] = useState(true);
  const [freeSpaceGB, setFreeSpaceGB] = useState(0);
  const [seasonsMatch, setSeasonsMatch] = useState(true);
  const [totalSpaceGB, setTotalSpaceGB] = useState(500);

  const refreshSystem = useCallback(async () => {
    if (!canViewAdmin) return;
    try {
      const status = await systemApi.getStatus();
      setServices(status.services);
      setVpnNode(status.vpnNode);
      setCanSwitchVpn(status.canSwitchVpn);
      setFreeSpaceGB(status.freeSpaceGB);
      setTotalSpaceGB(status.totalSpaceGB);
      setSeasonsMatch(status.seasonsMatch);
    } catch {
      // Keep last known status
    }
  }, [canViewAdmin]);

  useEffect(() => {
    if (!canViewAdmin) return;
    void refreshSystem();
    const timer = setInterval(() => void refreshSystem(), 20_000);
    return () => clearInterval(timer);
  }, [canViewAdmin, refreshSystem]);

  const allHealthy = useMemo(() => services.every((s) => s.status !== 'warning'), [services]);

  const vpnStatus = services.find((s) => s.id === 'gluetun')?.status ?? 'unknown';

  const adjustFreeSpace = useCallback((deltaGB: number) => {
    setFreeSpaceGB((gb) => Math.max(0, Number((gb + deltaGB).toFixed(1))));
  }, []);

  const switchVpn = useCallback(() => {
    notify('Switching ProtonVPN Node...', 'Restarting Gluetun + qBittorrent (~15s)');
    void systemApi
      .switchVpn()
      .then((res) => {
        setVpnNode(res.vpnNode);
        void refreshSystem();
        notify('Switched ProtonVPN Node', `Connected to ${res.vpnNode}`, 'success');
      })
      .catch((err) => {
        notify(
          'VPN Switch Failed',
          err instanceof Error ? err.message : 'Check that Docker is running',
          'warning'
        );
      });
  }, [notify, refreshSystem]);

  const scanJellyfin = useCallback(() => {
    void systemApi
      .scanJellyfin()
      .then(() => {
        notify(
          'Jellyfin Library Scan Triggered',
          'Scanning Anime, Anime Movies, Movies & TV Shows',
          'success'
        );
        setTimeout(() => onAfterScan?.(), 3500);
      })
      .catch((err) => {
        notify(
          'Jellyfin Scan Failed',
          err instanceof Error ? err.message : 'Check Jellyfin status',
          'warning'
        );
      });
  }, [notify, onAfterScan]);

  const syncProwlarr = useCallback(() => {
    void systemApi
      .syncProwlarr()
      .then(() => {
        notify('Prowlarr Indexers Synced', 'Synced active indexers to Sonarr & Radarr', 'success');
      })
      .catch((err) => {
        notify(
          'Prowlarr Sync Failed',
          err instanceof Error ? err.message : 'Check Prowlarr status',
          'warning'
        );
      });
  }, [notify]);

  const matchSeasons = useCallback(() => {
    void systemApi
      .useSonarrSeasons()
      .then(() => {
        setSeasonsMatch(true);
        notify('Seasons Now Match Sonarr', undefined, 'success');
      })
      .catch((err) => {
        notify(
          'Could Not Change Seerr',
          err instanceof Error ? err.message : 'Server error',
          'warning'
        );
      });
  }, [notify]);

  return {
    services,
    vpnNode,
    vpnStatus,
    canSwitchVpn,
    freeSpaceGB,
    totalSpaceGB,
    allHealthy,
    refreshSystem,
    adjustFreeSpace,
    switchVpn,
    scanJellyfin,
    syncProwlarr,
    seasonsMatch,
    matchSeasons,
  };
}
