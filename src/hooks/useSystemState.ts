import type { Dispatch, SetStateAction } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { LiveSystemStatus } from '../api/arrApi';
import { systemApi } from '../api/arrApi';
import { NO_ANSWER } from '../api/client';
import type { ServiceHealth, UserAccount } from '../types';
import { canViewAdminPages } from '../utils/roles';
import { summarizeServices } from '../utils/serviceHealth';
import type { NotifyFn } from './useToasts';

/** The services of the last answer, so their cards have a place before the next one. */
const SERVICES_KEY = 'yotsuba-system-services';
const POLL_MS = 20_000;
const SCAN_REFRESH_DELAY_MS = 3500;

function readLastServices(): ServiceHealth[] {
  try {
    return (JSON.parse(localStorage.getItem(SERVICES_KEY) ?? '[]') as ServiceHealth[]) ?? [];
  } catch {
    return [];
  }
}

function persistServiceShapes(services: ServiceHealth[]): void {
  // Their addresses and numbers are not kept
  const shapes = services.map(({ id, name, status, fixInService }) => ({
    id,
    name,
    status,
    fixInService,
    detail: '',
  }));
  localStorage.setItem(SERVICES_KEY, JSON.stringify(shapes));
}

export type SystemAction = 'vpn' | 'scan' | 'indexers' | 'seasons';

interface SystemActionSpec<T> {
  action: SystemAction;
  work: () => Promise<T>;
  failTitle: string;
  fallbackError: string;
  onSuccess: (res: T) => void;
}

function useScanRefreshTimer(onAfterScan?: () => void) {
  const scanTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onAfterScanRef = useRef(onAfterScan);
  onAfterScanRef.current = onAfterScan;

  const clearScanTimer = useCallback(() => {
    if (scanTimerRef.current !== null) {
      clearTimeout(scanTimerRef.current);
      scanTimerRef.current = null;
    }
  }, []);

  const scheduleScanRefresh = useCallback(() => {
    clearScanTimer();
    scanTimerRef.current = setTimeout(() => {
      scanTimerRef.current = null;
      onAfterScanRef.current?.();
    }, SCAN_REFRESH_DELAY_MS);
  }, [clearScanTimer]);

  useEffect(() => clearScanTimer, [clearScanTimer]);

  return { clearScanTimer, scheduleScanRefresh };
}

/** Runs one action at a time. What was started for someone else is not shown. */
function useActionRunner(adminId: string | null, notify: NotifyFn, clearScanTimer: () => void) {
  const [busyAction, setBusyAction] = useState<SystemAction | null>(null);
  const sessionSeqRef = useRef(0);

  useEffect(
    () => () => {
      sessionSeqRef.current += 1;
      clearScanTimer();
      setBusyAction(null);
    },
    [adminId, clearScanTimer]
  );

  const runAction = useCallback(
    <T,>({ action, work, failTitle, fallbackError, onSuccess }: SystemActionSpec<T>) => {
      const session = sessionSeqRef.current;
      const isSameSession = () => session === sessionSeqRef.current;
      setBusyAction(action);
      void work()
        .then((res) => {
          if (isSameSession()) onSuccess(res);
        })
        .catch((err) => {
          if (!isSameSession()) return;
          notify(failTitle, err instanceof Error ? err.message : fallbackError, 'warning');
        })
        .finally(() => {
          if (isSameSession()) setBusyAction(null);
        });
    },
    [notify]
  );

  return { busyAction, runAction };
}

function useSystemActions(
  /** Whoever may use them, or null. */
  adminId: string | null,
  notify: NotifyFn,
  refreshSystem: () => Promise<void>,
  setStatus: Dispatch<SetStateAction<LiveSystemStatus | null>>,
  onAfterScan?: () => void
) {
  const { clearScanTimer, scheduleScanRefresh } = useScanRefreshTimer(onAfterScan);
  const { busyAction, runAction } = useActionRunner(adminId, notify, clearScanTimer);

  const switchVpn = useCallback(() => {
    notify('Reconnecting the VPN', 'Downloads stop for a moment');
    runAction({
      action: 'vpn',
      work: () => systemApi.switchVpn(),
      failTitle: 'Could Not Reconnect the VPN',
      fallbackError: 'Check that Docker is running',
      onSuccess: (res) => {
        setStatus((prev) => (prev ? { ...prev, vpnNode: res.vpnNode } : prev));
        void refreshSystem();
        notify('VPN Reconnected', res.vpnNode, 'success');
      },
    });
  }, [notify, runAction, refreshSystem, setStatus]);

  const scanJellyfin = useCallback(() => {
    runAction({
      action: 'scan',
      work: () => systemApi.scanJellyfin(),
      failTitle: 'Could Not Scan Library',
      fallbackError: 'Check Jellyfin status',
      onSuccess: () => {
        notify('Library Scan Started', 'New files show up in a moment', 'success');
        scheduleScanRefresh();
      },
    });
  }, [notify, runAction, scheduleScanRefresh]);

  const syncProwlarr = useCallback(() => {
    runAction({
      action: 'indexers',
      work: () => systemApi.syncProwlarr(),
      failTitle: 'Could Not Sync Torrent Sites',
      fallbackError: 'Check Prowlarr status',
      onSuccess: () => notify('Torrent Site Sync Started', undefined, 'success'),
    });
  }, [notify, runAction]);

  const matchSeasons = useCallback(() => {
    runAction({
      action: 'seasons',
      work: () => systemApi.useSonarrSeasons(),
      failTitle: 'Could Not Use Sonarr Seasons',
      fallbackError: NO_ANSWER,
      onSuccess: () => {
        setStatus((prev) => (prev ? { ...prev, seasonsMatch: true } : prev));
        notify('Seasons Now Match Sonarr', undefined, 'success');
      },
    });
  }, [notify, runAction, setStatus]);

  return { busyAction, switchVpn, scanJellyfin, syncProwlarr, matchSeasons };
}

export function useSystemState(
  notify: NotifyFn,
  currentUser: UserAccount | null,
  onAfterScan?: () => void
) {
  const canViewAdmin = canViewAdminPages(currentUser?.role);
  const [status, setStatus] = useState<LiveSystemStatus | null>(null);
  const [isAnswering, setIsAnswering] = useState(true);
  const [expectedServices] = useState(readLastServices);
  const reqSeqRef = useRef(0);

  const refreshSystem = useCallback(async () => {
    if (!canViewAdmin) return;
    const seq = ++reqSeqRef.current;
    try {
      const next = await systemApi.getStatus();
      if (seq !== reqSeqRef.current) return;
      setStatus(next);
      setIsAnswering(true);
      persistServiceShapes(next.services);
    } catch {
      // The last known state stays, marked as old
      if (seq === reqSeqRef.current) setIsAnswering(false);
    }
  }, [canViewAdmin]);

  const actions = useSystemActions(
    canViewAdmin ? (currentUser?.id ?? null) : null,
    notify,
    refreshSystem,
    setStatus,
    onAfterScan
  );

  useEffect(() => {
    if (!canViewAdmin) {
      reqSeqRef.current += 1;
      setStatus(null);
      return;
    }
    void refreshSystem();
    const timer = setInterval(() => void refreshSystem(), POLL_MS);
    return () => clearInterval(timer);
  }, [canViewAdmin, refreshSystem]);

  const services = status?.services ?? [];
  return {
    services,
    expectedServices,
    isAnswering,
    isLoaded: status !== null,
    vpnNode: status?.vpnNode ?? null,
    isVpnDown: status?.isVpnDown ?? false,
    canSwitchVpn: status?.canSwitchVpn ?? false,
    freeSpaceGB: status?.freeSpaceGB ?? 0,
    totalSpaceGB: status?.totalSpaceGB ?? 0,
    seasonsMatch: status?.seasonsMatch ?? true,
    health: summarizeServices(services, isAnswering),
    refreshSystem,
    ...actions,
  };
}
