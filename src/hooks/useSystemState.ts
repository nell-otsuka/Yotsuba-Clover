import { useCallback, useEffect, useRef, useState } from 'react';
import { LiveSystemStatus, systemApi } from '../api/arrApi';
import { NO_ANSWER } from '../api/client';
import type { ServiceHealth, UserAccount } from '../types';
import { canViewAdminPages } from '../utils/roles';
import { summarizeServices } from '../utils/serviceHealth';
import type { NotifyFn } from './useToasts';

/** The services of the last answer, so their cards have a place before the next one. */
const SERVICES_KEY = 'yotsuba-system-services';

function readLastServices(): ServiceHealth[] {
  try {
    return (JSON.parse(localStorage.getItem(SERVICES_KEY) ?? '[]') as ServiceHealth[]) ?? [];
  } catch {
    return [];
  }
}

export type SystemAction = 'vpn' | 'scan' | 'indexers' | 'seasons';

export function useSystemState(
  notify: NotifyFn,
  currentUser: UserAccount | null,
  onAfterScan?: () => void
) {
  const canViewAdmin = canViewAdminPages(currentUser?.role);
  const [status, setStatus] = useState<LiveSystemStatus | null>(null);
  const [isAnswering, setIsAnswering] = useState(true);
  const [expectedServices] = useState(readLastServices);
  const [busyAction, setBusyAction] = useState<SystemAction | null>(null);
  const reqSeqRef = useRef(0);
  const scanTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onAfterScanRef = useRef(onAfterScan);
  onAfterScanRef.current = onAfterScan;

  const clearScanTimer = useCallback(() => {
    if (scanTimerRef.current !== null) {
      clearTimeout(scanTimerRef.current);
      scanTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearScanTimer, [clearScanTimer]);

  const refreshSystem = useCallback(async () => {
    if (!canViewAdmin) return;
    const seq = ++reqSeqRef.current;
    try {
      const next = await systemApi.getStatus();
      if (seq !== reqSeqRef.current) return;
      setStatus(next);
      setIsAnswering(true);
      // Their addresses and numbers are not kept
      const shapes = next.services.map(({ id, name, status, fixInService }) => ({
        id,
        name,
        status,
        fixInService,
        detail: '',
      }));
      localStorage.setItem(SERVICES_KEY, JSON.stringify(shapes));
    } catch {
      // The last known state stays, marked as old
      if (seq === reqSeqRef.current) setIsAnswering(false);
    }
  }, [canViewAdmin]);

  useEffect(() => {
    if (!canViewAdmin) {
      reqSeqRef.current += 1;
      clearScanTimer();
      setStatus(null);
      return;
    }
    void refreshSystem();
    const timer = setInterval(() => void refreshSystem(), 20_000);
    return () => clearInterval(timer);
  }, [canViewAdmin, refreshSystem, clearScanTimer]);

  const services = status?.services ?? [];
  const vpnNode = status?.vpnNode ?? null;
  const canSwitchVpn = status?.canSwitchVpn ?? false;
  const freeSpaceGB = status?.freeSpaceGB ?? 0;
  const totalSpaceGB = status?.totalSpaceGB ?? 0;
  const seasonsMatch = status?.seasonsMatch ?? true;
  const isVpnDown = status?.isVpnDown ?? false;
  const health = summarizeServices(services, isAnswering);

  const switchVpn = useCallback(() => {
    notify('Reconnecting the VPN', 'Downloads stop for a moment');
    setBusyAction('vpn');
    void systemApi
      .switchVpn()
      .then((res) => {
        setStatus((prev) => (prev ? { ...prev, vpnNode: res.vpnNode } : prev));
        void refreshSystem();
        notify('VPN Reconnected', res.vpnNode, 'success');
      })
      .catch((err) => {
        notify(
          'Could Not Reconnect the VPN',
          err instanceof Error ? err.message : 'Check that Docker is running',
          'warning'
        );
      })
      .finally(() => setBusyAction(null));
  }, [notify, refreshSystem]);

  const scanJellyfin = useCallback(() => {
    setBusyAction('scan');
    void systemApi
      .scanJellyfin()
      .then(() => {
        notify('Library Scan Started', 'New files show up in a moment', 'success');
        clearScanTimer();
        scanTimerRef.current = setTimeout(() => {
          scanTimerRef.current = null;
          onAfterScanRef.current?.();
        }, 3500);
      })
      .catch((err) => {
        notify(
          'Could Not Scan Library',
          err instanceof Error ? err.message : 'Check Jellyfin status',
          'warning'
        );
      })
      .finally(() => setBusyAction(null));
  }, [notify, clearScanTimer]);

  const syncProwlarr = useCallback(() => {
    setBusyAction('indexers');
    void systemApi
      .syncProwlarr()
      .then(() => {
        notify('Torrent Site Sync Started', undefined, 'success');
      })
      .catch((err) => {
        notify(
          'Could Not Sync Torrent Sites',
          err instanceof Error ? err.message : 'Check Prowlarr status',
          'warning'
        );
      })
      .finally(() => setBusyAction(null));
  }, [notify]);

  const matchSeasons = useCallback(() => {
    setBusyAction('seasons');
    void systemApi
      .useSonarrSeasons()
      .then(() => {
        setStatus((prev) => (prev ? { ...prev, seasonsMatch: true } : prev));
        notify('Seasons Now Match Sonarr', undefined, 'success');
      })
      .catch((err) => {
        notify(
          'Could Not Use Sonarr Seasons',
          err instanceof Error ? err.message : NO_ANSWER,
          'warning'
        );
      })
      .finally(() => setBusyAction(null));
  }, [notify]);

  return {
    busyAction,
    services,
    expectedServices,
    isAnswering,
    isLoaded: status !== null,
    vpnNode,
    isVpnDown,
    canSwitchVpn,
    freeSpaceGB,
    totalSpaceGB,
    health,
    refreshSystem,
    switchVpn,
    scanJellyfin,
    syncProwlarr,
    seasonsMatch,
    matchSeasons,
  };
}
