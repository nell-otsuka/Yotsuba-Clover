import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  CircleHelp,
  ExternalLink,
  FolderSync,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { ServiceHealth } from '../../types';
import { HealthTone, summarizeServices } from '../../utils/serviceHealth';
import { resolveServiceHref } from '../../utils/serviceLink';

const HEALTH_BADGE_STYLES: Record<HealthTone, string> = {
  checking: 'border-white/10 bg-white/[0.04] text-zinc-300',
  healthy: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300',
  warning: 'border-amber-400/25 bg-amber-500/10 text-amber-300',
};

interface SystemViewProps {
  isAdmin: boolean;
  canSwitchVpn: boolean;
  services: ServiceHealth[];
  seasonsMatch: boolean;
  onSwitchVpn: () => void;
  onScanJellyfin: () => void;
  onSyncProwlarr: () => void;
  onMatchSeasons: () => void;
}

export function SystemView({
  isAdmin,
  canSwitchVpn,
  services,
  seasonsMatch,
  onSwitchVpn,
  onScanJellyfin,
  onSyncProwlarr,
  onMatchSeasons,
}: SystemViewProps) {
  const health = summarizeServices(services);
  const HealthIcon = health.tone === 'warning' ? AlertTriangle : Activity;

  return (
    <div className="flex flex-col gap-5 pb-14">
      <section
        className={`grid gap-2 sm:flex sm:flex-wrap sm:items-center ${isAdmin ? 'grid-cols-2' : ''}`}
      >
        <div
          className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold max-sm:h-11 max-sm:justify-center max-sm:rounded-xl sm:mr-auto ${
            isAdmin && !canSwitchVpn ? 'max-sm:col-span-2' : ''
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
                className="bg-accent text-accent-fg inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 text-xs font-semibold transition-colors max-sm:h-11 sm:shrink-0"
              >
                <ShieldCheck className="h-4 w-4 shrink-0" />
                Switch VPN Node
              </button>
            )}
            <button
              onClick={onScanJellyfin}
              className="glass-pill inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 text-xs font-medium text-zinc-200 transition-colors max-sm:h-11 sm:shrink-0"
            >
              <FolderSync className="h-4 w-4 shrink-0 text-zinc-400" />
              <span className="truncate">Jellyfin Scan</span>
            </button>
            <button
              onClick={onSyncProwlarr}
              className="glass-pill inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 text-xs font-medium text-zinc-200 transition-colors max-sm:h-11 sm:shrink-0"
            >
              <RefreshCw className="h-4 w-4 shrink-0 text-zinc-400" />
              <span className="truncate">Sync Indexers</span>
            </button>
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
              className="bg-accent text-accent-fg h-9 shrink-0 rounded-xl px-4 text-xs font-semibold transition-colors"
            >
              Use Sonarr Seasons
            </button>
          )}
        </section>
      )}

      <section className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
        {services.map((svc) => {
          const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
          const href = isAdmin ? resolveServiceHref(svc.url, hostname) : null;
          return (
            <div key={svc.id} className="glass-panel flex flex-col gap-2 rounded-2xl px-3.5 py-3">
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
                className="line-clamp-2 min-h-8 text-[11px] leading-4 text-zinc-400"
                title={svc.detail}
              >
                {svc.detail}
              </p>

              <div className="mt-auto flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2 text-[11px]">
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
