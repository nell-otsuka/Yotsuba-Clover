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
import { useFeatures } from '../../hooks/useFeatures';
import { SystemAction } from '../../hooks/useSystemState';
import { ServiceHealth } from '../../types';
import { fillRows } from '../../utils/fillRows';
import { HealthSummary, HealthTone } from '../../utils/serviceHealth';
import { resolveServiceHref } from '../../utils/serviceLink';

const HEALTH_BADGE_STYLES: Record<HealthTone, string> = {
  checking: 'border-white/10 bg-white/[0.04] text-zinc-300',
  healthy: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300',
  warning: 'border-amber-400/25 bg-amber-500/10 text-amber-300',
};

/** Twelve columns hold rows of one to four cards without a gap. */
const PHONE_SPANS: Record<number, string> = { 1: 'col-span-12', 2: 'col-span-6' };
const DESKTOP_SPANS: Record<number, string> = {
  1: 'lg:col-span-12',
  2: 'lg:col-span-6',
  3: 'lg:col-span-4',
  4: 'lg:col-span-3',
};

interface SystemViewProps {
  isAdmin: boolean;
  canSwitchVpn: boolean;
  services: ServiceHealth[];
  health: HealthSummary;
  seasonsMatch: boolean;
  busyAction?: SystemAction | null;
  onSwitchVpn: () => void;
  onScanJellyfin: () => void;
  onSyncProwlarr: () => void;
  onMatchSeasons: () => void;
  onOpenSettings: (service: ServiceId) => void;
}

export function SystemView({
  isAdmin,
  canSwitchVpn,
  services,
  health,
  seasonsMatch,
  busyAction = null,
  onSwitchVpn,
  onScanJellyfin,
  onSyncProwlarr,
  onMatchSeasons,
  onOpenSettings,
}: SystemViewProps) {
  const { indexers } = useFeatures();
  const buttonCount = 1 + Number(canSwitchVpn) + Number(indexers);
  const phoneRows = fillRows(services.length, services.length % 2 === 0 ? 2 : 1);
  const desktopRows = fillRows(services.length, 4);
  const HealthIcon = health.tone === 'warning' ? AlertTriangle : Activity;

  return (
    <div className="flex flex-col gap-5 pb-14">
      <section
        className={`grid gap-2 sm:flex sm:flex-wrap sm:items-center ${isAdmin ? 'grid-cols-2' : ''}`}
      >
        <div
          className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold max-sm:h-11 max-sm:justify-center max-sm:rounded-xl sm:mr-auto ${
            isAdmin && buttonCount % 2 === 0 ? 'max-sm:col-span-2' : ''
          } ${HEALTH_BADGE_STYLES[health.tone]}`}
        >
          <HealthIcon className="h-3.5 w-3.5 max-sm:h-4 max-sm:w-4" />
          {health.label}
        </div>

        {isAdmin && (
          <>
            {canSwitchVpn && (
              <button
                onClick={onSwitchVpn}
                disabled={busyAction !== null}
                className="bg-accent text-accent-fg inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 text-xs font-semibold transition-colors disabled:opacity-50 max-sm:h-11 sm:shrink-0"
              >
                {busyAction === 'vpn' ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                ) : (
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                )}
                Switch VPN Node
              </button>
            )}
            <button
              onClick={onScanJellyfin}
              disabled={busyAction !== null}
              className="glass-pill inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 text-xs font-medium text-zinc-200 transition-colors disabled:opacity-50 max-sm:h-11 sm:shrink-0"
            >
              {busyAction === 'scan' ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-zinc-400" />
              ) : (
                <FolderSync className="h-4 w-4 shrink-0 text-zinc-400" />
              )}
              <span className="truncate">Scan Library</span>
            </button>
            {indexers && (
              <button
                onClick={onSyncProwlarr}
                disabled={busyAction !== null}
                className="glass-pill inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 text-xs font-medium text-zinc-200 transition-colors disabled:opacity-50 max-sm:h-11 sm:shrink-0"
              >
                <RefreshCw
                  className={`h-4 w-4 shrink-0 text-zinc-400 ${busyAction === 'indexers' ? 'animate-spin' : ''}`}
                />
                <span className="truncate">Sync Indexers</span>
              </button>
            )}
          </>
        )}
      </section>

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
        {services.map((svc, index) => {
          const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
          const href = isAdmin ? resolveServiceHref(svc.url, hostname) : null;
          return (
            <div
              key={svc.id}
              className={`glass-panel flex flex-col gap-2 rounded-2xl px-3.5 py-3 ${PHONE_SPANS[phoneRows[index]]} ${DESKTOP_SPANS[desktopRows[index]]}`}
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
                  <p className="truncate text-[11px] text-zinc-500">{svc.role}</p>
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
                className={`line-clamp-2 text-[11px] leading-4 text-zinc-400 ${phoneRows[index] === 1 ? 'lg:min-h-8' : 'min-h-8'}`}
                title={svc.detail}
              >
                {svc.detail}
              </p>

              {isAdmin && svc.status === 'warning' && (
                <button
                  type="button"
                  onClick={() => onOpenSettings(svc.id as ServiceId)}
                  className={`${SMALL_BUTTON_CLASS} w-full`}
                >
                  Fix in Settings
                </button>
              )}

              <div className="mt-auto flex items-center justify-between gap-2 text-[11px]">
                <span className="truncate text-zinc-500">{svc.metricLabel || 'Status'}</span>
                <span className="shrink-0 rounded-md border border-white/10 bg-white/[0.05] px-2 py-0.5 font-mono text-[10px] font-medium text-zinc-200 tabular-nums">
                  {svc.metric}
                </span>
              </div>
            </div>
          );
        })}
      </section>
    </div>
  );
}
