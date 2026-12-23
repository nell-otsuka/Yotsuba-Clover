import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  CircleHelp,
  ExternalLink,
  FolderSync,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { MediaItem, ServiceHealth } from '../../types';
import { HealthTone, summarizeServices } from '../../utils/serviceHealth';
import { resolveServiceHref } from '../../utils/serviceLink';
import {
  BYTES_PER_GB,
  StoragePressureTone,
  computeStorageBreakdown,
  formatStorageBytes,
  storagePressureTone,
  totalItemBytes,
} from '../../utils/storage';

const HEALTH_BADGE_STYLES: Record<HealthTone, string> = {
  checking: 'border-white/10 bg-white/[0.04] text-zinc-300',
  healthy: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300',
  warning: 'border-amber-400/25 bg-amber-500/10 text-amber-300',
};

const STORAGE_TONE_STYLES: Record<StoragePressureTone, { bar: string; readout: string }> = {
  neutral: { bar: 'bg-white/30', readout: 'text-zinc-300' },
  warning: { bar: 'bg-amber-400/80', readout: 'text-amber-300' },
  critical: { bar: 'bg-red-400/85', readout: 'text-red-300' },
};

interface SystemViewProps {
  isAdmin: boolean;
  canSwitchVpn: boolean;
  services: ServiceHealth[];
  seasonsMatch: boolean;
  freeSpaceGB: number;
  totalSpaceGB: number;
  readyItems: MediaItem[];
  libraryItems?: MediaItem[];
  onSwitchVpn: () => void;
  onScanJellyfin: () => void;
  onSyncProwlarr: () => void;
  onMatchSeasons: () => void;
  onDeleteTitle: (item: MediaItem) => void;
  onOpenItem: (item: MediaItem) => void;
}

export function SystemView({
  isAdmin,
  canSwitchVpn,
  services,
  seasonsMatch,
  freeSpaceGB,
  totalSpaceGB,
  readyItems,
  libraryItems,
  onSwitchVpn,
  onScanJellyfin,
  onSyncProwlarr,
  onMatchSeasons,
  onDeleteTitle,
  onOpenItem,
}: SystemViewProps) {
  const health = summarizeServices(services);
  const HealthIcon = health.tone === 'warning' ? AlertTriangle : Activity;
  const allTracked = libraryItems ?? readyItems;
  const totalMediaGB = allTracked.reduce((sum, i) => sum + totalItemBytes(i) / BYTES_PER_GB, 0);
  const storage = computeStorageBreakdown(totalSpaceGB, freeSpaceGB, totalMediaGB);
  const storageStyles = STORAGE_TONE_STYLES[storagePressureTone(freeSpaceGB, totalSpaceGB)];

  const largestItems = [...readyItems]
    .filter((i) => totalItemBytes(i) > 0)
    .sort((a, b) => totalItemBytes(b) - totalItemBytes(a))
    .slice(0, 6);

  return (
    <div className="flex flex-col gap-6 pb-14">
      <section className="flex flex-wrap items-center justify-between gap-3">
        <div
          className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold ${HEALTH_BADGE_STYLES[health.tone]}`}
        >
          <HealthIcon className="h-3.5 w-3.5" />
          {health.label}
        </div>

        {isAdmin && (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {canSwitchVpn && (
              <button
                onClick={onSwitchVpn}
                className="bg-accent text-accent-fg inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-4 text-xs font-semibold"
              >
                <ShieldCheck className="h-4 w-4" />
                Switch VPN Node
              </button>
            )}
            <button
              onClick={onScanJellyfin}
              className="glass-pill inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-4 text-xs font-medium text-zinc-200"
            >
              <FolderSync className="h-4 w-4 text-zinc-400" />
              Force Jellyfin Scan
            </button>
            <button
              onClick={onSyncProwlarr}
              className="glass-pill inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-4 text-xs font-medium text-zinc-200"
            >
              <RefreshCw className="h-4 w-4 text-zinc-400" />
              Sync Indexers
            </button>
          </div>
        )}
      </section>

      {!seasonsMatch && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/20 bg-amber-500/[0.07] px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-sm font-bold text-white">Seasons Do Not Match Sonarr</h2>
            <p className="mt-1 text-xs leading-relaxed text-zinc-300">
              Seerr counts the seasons of some shows differently, so the wrong season could be
              downloaded.
            </p>
          </div>
          {isAdmin && (
            <button
              onClick={onMatchSeasons}
              className="bg-accent text-accent-fg h-9 shrink-0 rounded-xl px-4 text-xs font-semibold"
            >
              Use Sonarr Seasons
            </button>
          )}
        </section>
      )}

      <section className="glass-panel flex flex-col gap-4 rounded-2xl p-5">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <HardDrive className="h-4 w-4 text-zinc-300" />
              <h2 className="font-display text-sm font-bold text-white">Host Media Storage</h2>
            </div>
            <span className={`font-mono text-xs tabular-nums ${storageStyles.readout}`}>
              {totalSpaceGB > 0
                ? `${freeSpaceGB.toFixed(1)} GB free / ${totalSpaceGB} GB`
                : 'Disk space unavailable'}
            </span>
          </div>

          {totalSpaceGB > 0 && (
            <>
              <div className="mt-3 flex h-2.5 w-full gap-px overflow-hidden rounded-full bg-white/10">
                {storage.mediaWidthPct > 0 && (
                  <div
                    title={`Media library: ${storage.mediaGB.toFixed(1)} GB (${storage.mediaPct}%)`}
                    className="bg-accent h-full transition-all duration-500"
                    style={{ width: `${storage.mediaWidthPct}%` }}
                  />
                )}
                {storage.otherWidthPct > 0 && (
                  <div
                    title={`Other files: ${storage.otherGB.toFixed(1)} GB`}
                    className={`h-full transition-all duration-500 ${storageStyles.bar}`}
                    style={{ width: `${storage.otherWidthPct}%` }}
                  />
                )}
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-zinc-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="bg-accent h-2 w-2 rounded-full" />
                  <span>
                    Media library: {storage.mediaGB.toFixed(1)} GB
                    {storage.mediaGB > 0 ? ` (${storage.mediaPct < 1 ? '<1' : storage.mediaPct}%)` : ''}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className={`h-2 w-2 rounded-full ${storageStyles.bar}`} />
                  <span>Other files: {storage.otherGB.toFixed(1)} GB</span>
                </span>
                <span className="ml-auto text-zinc-500 tabular-nums">
                  {storage.usedPct}% allocated
                </span>
              </div>
            </>
          )}
        </div>

        {largestItems.length > 0 && (
          <div className="flex flex-col gap-2.5 border-t border-white/[0.07] pt-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Largest Media on Disk
            </div>
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
              {largestItems.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2"
                >
                  <button
                    onClick={() => onOpenItem(item)}
                    className="truncate text-left text-xs font-medium text-zinc-200 hover:text-white hover:underline"
                  >
                    {item.title}
                  </button>
                  <div className="flex shrink-0 items-center gap-2.5">
                    <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                      {formatStorageBytes(totalItemBytes(item))}
                    </span>
                    {isAdmin && (
                      <button
                        onClick={() => onDeleteTitle(item)}
                        className="inline-flex h-7 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2 text-[11px] text-zinc-300 transition-colors hover:border-red-400/35 hover:bg-red-500/15 hover:text-red-200"
                      >
                        <Trash2 className="h-3 w-3" />
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {services.map((svc) => {
          const href = isAdmin ? resolveServiceHref(svc.url, window.location.hostname) : null;
          return (
            <div
              key={svc.id}
              className="glass-panel flex flex-col justify-between gap-3 rounded-2xl p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  {href ? (
                    <a
                      href={href}
                      target="_blank"
                      rel="noreferrer"
                      className="group inline-flex items-center gap-1.5 font-display text-sm font-bold text-white transition-colors hover:text-accent"
                    >
                      <span className="truncate">{svc.name}</span>
                      <ExternalLink className="h-3 w-3 shrink-0 text-zinc-500 transition-colors group-hover:text-accent" />
                    </a>
                  ) : (
                    <h3 className="font-display text-sm font-bold text-white">{svc.name}</h3>
                  )}
                  <p className="text-[11px] text-zinc-500">{svc.role}</p>
                </div>
                {svc.status === 'healthy' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                ) : svc.status === 'unknown' ? (
                  <CircleHelp className="h-4 w-4 shrink-0 text-zinc-500" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                )}
              </div>

              <p className="text-xs leading-relaxed text-zinc-400">{svc.detail}</p>

              <div className="flex items-center justify-between border-t border-white/[0.06] pt-2.5 text-[11px]">
                <span className="text-zinc-500">{svc.metricLabel || 'Status'}</span>
                <span className="rounded-md border border-white/10 bg-white/[0.05] px-2 py-0.5 font-mono text-[10px] font-medium text-zinc-200">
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
