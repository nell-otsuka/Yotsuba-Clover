import type { ReactNode } from 'react';
import { Activity, AlertTriangle, FolderSync, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import type { ServiceId } from '../../api/settingsApi';
import { TabStrip } from '../../components/ui/TabStrip';
import { useFeatures } from '../../hooks/useFeatures';
import type { SystemAction } from '../../hooks/useSystemState';
import type { ServiceHealth } from '../../types';
import { fillRows } from '../../utils/format';
import type { HealthSummary, HealthTone } from '../../utils/serviceHealth';
import { SERVICE_INFO, SERVICE_ORDER } from '../services';
import type { CardAction } from './ServiceHealthCard';
import { ServiceHealthCard } from './ServiceHealthCard';

const HEALTH_BADGE_STYLES: Record<HealthTone, string> = {
  checking: 'border-white/10 bg-white/[0.04] text-zinc-300',
  healthy: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300',
  warning: 'border-amber-400/25 bg-amber-500/10 text-amber-300',
};

/** Twelve columns hold rows of one to three cards without a gap. */
const DESKTOP_SPANS: Record<number, string> = {
  1: 'lg:col-span-12',
  2: 'lg:col-span-6',
  3: 'lg:col-span-4',
};

export type SystemTab = 'services' | 'storage';

export interface SystemStatusProps {
  services: ServiceHealth[];
  /** Whose cards show before the first answer. */
  expectedServices: ServiceHealth[];
  /** False while the last refresh got no answer, so nothing is known for sure. */
  isAnswering: boolean;
  health: HealthSummary;
  isDiskNearlyFull: boolean;
  canSwitchVpn: boolean;
  seasonsMatch: boolean;
  busyAction?: SystemAction | null;
}

export interface SystemActionsProps {
  onReconnectVpn: () => void;
  onScanJellyfin: () => void;
  onSyncProwlarr: () => void;
  onMatchSeasons: () => void;
  onOpenSettings: (service: ServiceId) => void;
}

export interface SystemViewProps {
  tab: SystemTab;
  onSelectTab: (tab: SystemTab) => void;
  /** What the Storage tab holds. */
  storage: ReactNode;
  isAdmin: boolean;
  status: SystemStatusProps;
  actions: SystemActionsProps;
}

/** What can be done with a service that answers, or to bring it back. */
function listServiceActions(
  service: ServiceHealth,
  canSwitchVpn: boolean,
  isFirstCheck: boolean,
  actions: SystemActionsProps
): CardAction[] {
  if (service.id === 'gluetun' && (canSwitchVpn || isFirstCheck)) {
    return [{ id: 'vpn', label: 'Reconnect VPN', icon: ShieldCheck, run: actions.onReconnectVpn }];
  }
  if (service.status !== 'healthy') return [];
  if (service.id === 'jellyfin') {
    return [{ id: 'scan', label: 'Scan Library', icon: FolderSync, run: actions.onScanJellyfin }];
  }
  if (service.id === 'prowlarr') {
    return [
      { id: 'indexers', label: 'Sync Torrent Sites', icon: RefreshCw, run: actions.onSyncProwlarr },
    ];
  }
  return [];
}

function SeasonsMismatchBanner({
  isAdmin,
  busyAction,
  onMatchSeasons,
}: {
  isAdmin: boolean;
  busyAction: SystemAction | null;
  onMatchSeasons: () => void;
}) {
  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/20 bg-amber-500/[0.07] px-5 py-4">
      <div className="min-w-0 flex-1">
        <h2 className="font-display text-base font-bold text-white">
          Seasons Do Not Match Sonarr
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-zinc-300">
          Seerr counts the seasons of some shows differently, so the wrong season could be
          downloaded.
        </p>
      </div>
      {isAdmin && (
        <button
          type="button"
          onClick={onMatchSeasons}
          disabled={busyAction !== null}
          className="bg-accent text-accent-fg inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold transition-colors disabled:opacity-50"
        >
          {busyAction === 'seasons' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          Use Sonarr Seasons
        </button>
      )}
    </section>
  );
}

export function SystemView({
  tab,
  onSelectTab,
  storage,
  isAdmin,
  status,
  actions,
}: SystemViewProps) {
  const features = useFeatures();
  const busyAction = status.busyAction ?? null;
  const isFirstCheck = status.services.length === 0;
  const setUp = ['jellyfin', ...features.services.filter((id) => id !== 'anilist')] as ServiceId[];
  const expected: ServiceHealth[] =
    status.expectedServices.length > 0
      ? status.expectedServices
      : setUp.map((id) => ({ id, name: SERVICE_INFO[id].name, status: 'healthy', detail: '' }));
  const known = isFirstCheck ? expected : status.services;
  // In the order of Settings
  const shown = SERVICE_ORDER.flatMap((id) => known.filter((s) => s.id === id));
  const desktopRows = fillRows(shown.length, 3);
  const HealthIcon = status.health.tone === 'warning' ? AlertTriangle : Activity;

  const tabs: { id: SystemTab; label: string; needsCare: boolean }[] = [
    { id: 'services', label: 'Services', needsCare: status.health.tone === 'warning' },
    { id: 'storage', label: 'Storage', needsCare: status.isDiskNearlyFull },
  ];

  return (
    <div className="flex flex-col gap-5 pb-14">
      <h1 className="sr-only">System</h1>
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <TabStrip label="System sections">
          {tabs.map(({ id, label, needsCare }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              tabIndex={tab === id ? 0 : -1}
              onClick={() => onSelectTab(id)}
              className={`flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-4 py-1.5 text-xs font-semibold transition-colors max-sm:py-2 ${
                tab === id ? 'bg-accent text-accent-fg' : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              {label}
              {needsCare && tab !== id && (
                <span title="Needs Attention" className="h-1.5 w-1.5 rounded-full bg-amber-400" />
              )}
            </button>
          ))}
        </TabStrip>
        {tab === 'services' && (
          <div
            className={`inline-flex h-9 items-center justify-center gap-2 rounded-xl border px-3 text-xs font-semibold ${HEALTH_BADGE_STYLES[status.health.tone]}`}
          >
            <HealthIcon className="h-3.5 w-3.5" />
            {status.health.label}
          </div>
        )}
      </div>

      {tab === 'storage' && storage}
      {tab === 'services' && (
        <>
          {!status.seasonsMatch && (
            <SeasonsMismatchBanner
              isAdmin={isAdmin}
              busyAction={busyAction}
              onMatchSeasons={actions.onMatchSeasons}
            />
          )}

          <section
            aria-busy={isFirstCheck && status.isAnswering}
            className="grid grid-cols-12 gap-2.5 sm:gap-3"
          >
            {shown.map((svc, index) => (
              <ServiceHealthCard
                key={svc.id}
                service={svc}
                spanClass={DESKTOP_SPANS[desktopRows[index]]}
                isAnswering={status.isAnswering}
                isFirstCheck={isFirstCheck}
                isAdmin={isAdmin}
                busyAction={busyAction}
                actions={
                  isAdmin
                    ? listServiceActions(svc, status.canSwitchVpn, isFirstCheck, actions)
                    : []
                }
                onOpenSettings={actions.onOpenSettings}
              />
            ))}
          </section>
        </>
      )}
    </div>
  );
}
