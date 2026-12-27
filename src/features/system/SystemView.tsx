import { ComponentType, ReactNode } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  CircleHelp,
  ExternalLink,
  FolderSync,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { ServiceId } from '../../api/settingsApi';
import { SMALL_BUTTON_CLASS } from '../../components/ui/buttonClasses';
import { TabStrip } from '../../components/ui/TabStrip';
import { SystemAction } from '../../hooks/useSystemState';
import { ServiceHealth } from '../../types';
import { fillRows } from '../../utils/fillRows';
import { HealthSummary, HealthTone } from '../../utils/serviceHealth';
import { resolveServiceHref } from '../../utils/serviceLink';
import { SERVICE_INFO, SERVICE_ORDER } from '../services/serviceInfo';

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

type SystemTab = 'services' | 'storage';

interface CardAction {
  id: SystemAction;
  label: string;
  icon: ComponentType<{ className?: string }>;
  run: () => void;
}

interface SystemViewProps {
  tab: SystemTab;
  onSelectTab: (tab: SystemTab) => void;
  /** What the Storage tab holds. */
  storage: ReactNode;
  isDiskNearlyFull: boolean;
  isAdmin: boolean;
  canSwitchVpn: boolean;
  services: ServiceHealth[];
  health: HealthSummary;
  seasonsMatch: boolean;
  busyAction?: SystemAction | null;
  onReconnectVpn: () => void;
  onScanJellyfin: () => void;
  onSyncProwlarr: () => void;
  onMatchSeasons: () => void;
  onOpenSettings: (service: ServiceId) => void;
}

export function SystemView({
  tab,
  onSelectTab,
  storage,
  isDiskNearlyFull,
  isAdmin,
  canSwitchVpn,
  services,
  health,
  seasonsMatch,
  busyAction = null,
  onReconnectVpn,
  onScanJellyfin,
  onSyncProwlarr,
  onMatchSeasons,
  onOpenSettings,
}: SystemViewProps) {
  // In the order of Settings
  const shown = SERVICE_ORDER.flatMap((id) => services.filter((s) => s.id === id));
  const desktopRows = fillRows(shown.length, 3);
  const HealthIcon = health.tone === 'warning' ? AlertTriangle : Activity;

  const tabs: { id: SystemTab; label: string; needsCare: boolean }[] = [
    { id: 'services', label: 'Services', needsCare: health.tone === 'warning' },
    { id: 'storage', label: 'Storage', needsCare: isDiskNearlyFull },
  ];

  /** What can be done with a service that answers, or to bring it back. */
  const listActions = ({ id, status }: ServiceHealth): CardAction[] => {
    if (id === 'gluetun' && canSwitchVpn) {
      return [{ id: 'vpn', label: 'Reconnect VPN', icon: ShieldCheck, run: onReconnectVpn }];
    }
    if (status !== 'healthy') return [];
    if (id === 'jellyfin') {
      return [{ id: 'scan', label: 'Scan Library', icon: FolderSync, run: onScanJellyfin }];
    }
    if (id === 'prowlarr') {
      return [{ id: 'indexers', label: 'Sync Indexers', icon: RefreshCw, run: onSyncProwlarr }];
    }
    return [];
  };

  return (
    <div className="flex flex-col gap-5 pb-14">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <TabStrip>
          {tabs.map(({ id, label, needsCare }) => (
            <button
              key={id}
              type="button"
              aria-pressed={tab === id}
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
            className={`inline-flex h-9 items-center justify-center gap-2 rounded-xl border px-3 text-xs font-semibold ${HEALTH_BADGE_STYLES[health.tone]}`}
          >
            <HealthIcon className="h-3.5 w-3.5" />
            {health.label}
          </div>
        )}
      </div>

      {tab === 'storage' && storage}
      {tab === 'services' && (
        <>
          {!seasonsMatch && (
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
                  onClick={onMatchSeasons}
                  disabled={busyAction !== null}
                  className="bg-accent text-accent-fg inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold transition-colors disabled:opacity-50"
                >
                  {busyAction === 'seasons' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Use Sonarr Seasons
                </button>
              )}
            </section>
          )}

          <section className="grid grid-cols-12 gap-2.5 sm:gap-3">
            {shown.map((svc, index) => {
              const actions = isAdmin ? listActions(svc) : [];
              const needsFix = isAdmin && svc.status === 'warning';
              const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
              const href = isAdmin ? resolveServiceHref(svc.url, hostname) : null;
              return (
                <div
                  key={svc.id}
                  className={`glass-panel flex flex-col gap-2 rounded-2xl px-3.5 py-3 col-span-12 ${DESKTOP_SPANS[desktopRows[index]]}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      {href ? (
                        <a
                          href={href}
                          target="_blank"
                          rel="noreferrer"
                          className="group flex h-5 items-center gap-1.5 font-display text-sm font-bold text-white transition-colors hover:text-accent"
                        >
                          <span className="truncate">{svc.name}</span>
                          <ExternalLink className="h-3 w-3 shrink-0 text-zinc-500 transition-colors group-hover:text-accent" />
                        </a>
                      ) : (
                        <h3 className="h-5 truncate font-display text-sm font-bold leading-5 text-white">
                          {svc.name}
                        </h3>
                      )}
                      <p className="truncate text-[11px] text-zinc-500">
                        {SERVICE_INFO[svc.id as ServiceId].use}
                      </p>
                    </div>
                    {svc.status === 'healthy' ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                    ) : svc.status === 'unknown' ? (
                      <CircleHelp className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    )}
                  </div>

                  <p
                    className="line-clamp-2 text-[11px] leading-4 text-zinc-400"
                    title={svc.detail}
                  >
                    {svc.detail}
                  </p>

                  {(needsFix || actions.length > 0) && (
                    <div className="mt-auto flex gap-2 pt-1">
                      {actions.map(({ id, label, icon: Icon, run }) => (
                        <button
                          key={id}
                          type="button"
                          onClick={run}
                          disabled={busyAction !== null}
                          className={`${SMALL_BUTTON_CLASS} min-w-0 flex-1`}
                        >
                          {busyAction === id ? (
                            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-zinc-400" />
                          ) : (
                            <Icon className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                          )}
                          {label}
                        </button>
                      ))}
                      {needsFix && (
                        <button
                          type="button"
                          onClick={() => onOpenSettings(svc.id as ServiceId)}
                          className={`${SMALL_BUTTON_CLASS} min-w-0 flex-1`}
                        >
                          Fix in Settings
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        </>
      )}
    </div>
  );
}
