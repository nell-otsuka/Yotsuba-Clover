import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  FolderSync,
  HardDrive,
  Radio,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { MediaItem, ServiceHealth } from '../../types';

interface SystemViewProps {
  services: ServiceHealth[];
  vpnNode: string;
  freeSpaceGB: number;
  totalSpaceGB: number;
  readyItems: MediaItem[];
  onSwitchVpn: () => void;
  onScanJellyfin: () => void;
  onSyncProwlarr: () => void;
  onFreeSpace: (item: MediaItem) => void;
  onOpenItem: (item: MediaItem) => void;
}

export function SystemView({
  services,
  vpnNode,
  freeSpaceGB,
  totalSpaceGB,
  readyItems,
  onSwitchVpn,
  onScanJellyfin,
  onSyncProwlarr,
  onFreeSpace,
  onOpenItem,
}: SystemViewProps) {
  const usedGB = Math.max(0, totalSpaceGB - freeSpaceGB);
  const usedPct = Math.min(99, Math.round((usedGB / totalSpaceGB) * 100));

  const largestItems = [...readyItems]
    .filter((i) => (i.sizeGB || 0) > 0)
    .sort((a, b) => (b.sizeGB || 0) - (a.sizeGB || 0))
    .slice(0, 5);

  return (
    <div className="flex flex-col gap-6 pb-14">
      <section className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300">
          <Activity className="h-3.5 w-3.5" />
          All {services.length} Containers Healthy
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            onClick={onSwitchVpn}
            className="bg-accent text-accent-fg inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-4 text-xs font-semibold"
          >
            <ShieldCheck className="h-4 w-4" />
            Switch VPN Node
          </button>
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
      </section>

      <section className="glass-panel grid grid-cols-1 gap-6 rounded-2xl p-5 lg:grid-cols-[1.2fr_1fr]">
        <div className="flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <HardDrive className="h-4 w-4 text-zinc-300" />
                <h2 className="font-display text-sm font-bold text-white">
                  C:\media-server\data Storage
                </h2>
              </div>
              <span className="font-mono text-xs text-zinc-300">
                {freeSpaceGB.toFixed(1)} GB free / {totalSpaceGB} GB
              </span>
            </div>

            <div className="mt-3 h-3 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  usedPct > 88 ? 'bg-amber-300' : 'bg-accent'
                }`}
                style={{ width: `${usedPct}%` }}
              />
            </div>

            <div className="mt-2 flex items-center justify-between text-[11px] text-zinc-500">
              <span>{usedPct}% allocated (Windows + Apps + Media)</span>
              <span>1× auto-move active (0 GB duplicate seeds)</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.025] px-3.5 py-2.5 text-xs text-zinc-300">
            <Radio className="h-4 w-4 text-emerald-400" />
            <span>
              Active ProtonVPN endpoint: <strong className="text-white">{vpnNode}</strong>
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Largest Media on Disk (1-Click Reclaim)
          </div>
          {largestItems.length > 0 ? (
            largestItems.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2"
              >
                <button
                  onClick={() => onOpenItem(item)}
                  className="truncate text-xs font-medium text-zinc-200 hover:text-white hover:underline"
                >
                  {item.title}
                </button>
                <div className="flex shrink-0 items-center gap-2.5">
                  <span className="font-mono text-[11px] text-zinc-400">
                    {item.sizeGB?.toFixed(1)} GB
                  </span>
                  <button
                    onClick={() => onFreeSpace(item)}
                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2 text-[11px] text-zinc-300 hover:border-red-400/35 hover:bg-red-500/15 hover:text-red-200"
                  >
                    <Trash2 className="h-3 w-3" />
                    Free
                  </button>
                </div>
              </div>
            ))
          ) : (
            <p className="py-4 text-xs text-zinc-500">No large video files currently on disk.</p>
          )}
        </div>
      </section>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {services.map((svc) => (
          <div
            key={svc.id}
            className="glass-panel flex flex-col justify-between gap-3 rounded-2xl p-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-bold text-white">{svc.name}</h3>
                <p className="text-[11px] text-zinc-500">{svc.role}</p>
              </div>
              {svc.status === 'healthy' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
              )}
            </div>

            <p className="text-xs leading-relaxed text-zinc-400">{svc.detail}</p>

            <div className="flex items-center justify-between border-t border-white/[0.06] pt-2.5 text-[11px]">
              <span className="text-zinc-500">Status</span>
              <span className="rounded-md border border-white/10 bg-white/[0.05] px-2 py-0.5 font-mono text-[10px] font-medium text-zinc-200">
                {svc.metric}
              </span>
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
