import {
  Activity,
  CheckCircle2,
  Download,
  HardDrive,
  Play,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { MediaItem, ServiceHealth } from '../../types';
import { clampDownloadPct } from '../../utils/format';

const VPN_ICON_STYLES: Record<ServiceHealth['status'], string> = {
  healthy: 'text-emerald-400',
  warning: 'text-amber-400',
  unknown: 'text-zinc-500',
};

interface DownloadsViewProps {
  isAdmin: boolean;
  items: MediaItem[];
  vpnNode: string;
  vpnStatus: ServiceHealth['status'];
  canSwitchVpn: boolean;
  onOpenItem: (item: MediaItem) => void;
  onWatchItem: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onSwapTorrent: (item: MediaItem) => void;
  onOpenReleases: (item: MediaItem) => void;
  onCancelDownload: (item: MediaItem) => void;
  onFreeSpace: (item: MediaItem) => void;
  onSwitchVpn: () => void;
}

export function DownloadsView({
  isAdmin,
  items,
  vpnNode,
  vpnStatus,
  canSwitchVpn,
  onOpenItem,
  onWatchItem,
  onSwapTorrent,
  onOpenReleases,
  onCancelDownload,
  onFreeSpace,
  onSwitchVpn,
}: DownloadsViewProps) {
  const active = items.filter((i) => i.libraryStatus === 'downloading');
  const ready = items.filter((i) => i.libraryStatus === 'ready');

  const totalSpeed = active.reduce((sum, i) => sum + (i.downloadSpeedMBs || 0), 0);
  const totalUsedGB = ready.reduce((sum, i) => sum + (i.sizeGB || 0), 0);

  return (
    <div className="flex flex-col gap-6 pb-14">
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="glass-panel flex items-center justify-between rounded-2xl p-4">
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Live Throughput
            </div>
            <div className="mt-1 font-display text-2xl font-bold text-white">
              {totalSpeed.toFixed(1)}{' '}
              <span className="text-sm font-medium text-zinc-400">MB/s</span>
            </div>
            <div className="mt-0.5 text-[11px] text-zinc-500">
              {active.length} active torrent{active.length === 1 ? '' : 's'} · 1× auto-move
            </div>
          </div>
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] text-white">
            <Activity className="h-5 w-5" />
          </div>
        </div>

        <div className="glass-panel flex items-center justify-between rounded-2xl p-4">
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              VPN Tunnel (Killswitch)
            </div>
            <div className="mt-1 flex items-center gap-2 font-display text-lg font-bold text-white">
              <ShieldCheck className={`h-4 w-4 ${VPN_ICON_STYLES[vpnStatus]}`} />
              {vpnNode}
            </div>
            {isAdmin && canSwitchVpn && (
              <button
                onClick={onSwitchVpn}
                className="mt-1 text-[11px] font-medium text-zinc-400 underline-offset-2 hover:text-white hover:underline"
              >
                Slow speeds? Switch WireGuard node
              </button>
            )}
          </div>
        </div>

        <div className="glass-panel flex items-center justify-between rounded-2xl p-4">
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Library Footprint
            </div>
            <div className="mt-1 font-display text-2xl font-bold text-white">
              {totalUsedGB.toFixed(1)} <span className="text-sm font-medium text-zinc-400">GB</span>
            </div>
            <div className="mt-0.5 text-[11px] text-zinc-500">
              {ready.length} titles installed · Zero duplicates
            </div>
          </div>
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] text-zinc-300">
            <HardDrive className="h-5 w-5" />
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Download className="h-4 w-4 text-white" />
            <h2 className="font-display text-base font-bold text-white">Active Queue</h2>
            <span className="rounded-md border border-white/10 bg-white/[0.05] px-2 py-0.5 text-xs text-zinc-400">
              {active.length}
            </span>
          </div>
          {isAdmin && (
            <span className="hidden text-xs text-zinc-500 md:inline">
              Cancel &amp; Wipe removes torrent, partial files &amp; Arr queue entry in one click
            </span>
          )}
        </div>

        {active.length > 0 ? (
          <div className="flex flex-col gap-3">
            {active.map((item) => (
              <div
                key={item.id}
                className="glass-panel flex flex-col gap-4 rounded-2xl p-4 sm:flex-row sm:items-center"
              >
                <button
                  onClick={() => onOpenItem(item)}
                  className="h-24 w-16 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-zinc-900"
                >
                  <img src={item.poster} alt={item.title} className="h-full w-full object-cover" />
                </button>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      onClick={() => onOpenItem(item)}
                      className="font-display text-base font-bold text-white hover:underline"
                    >
                      {item.title}
                    </button>
                    <div className="flex items-center gap-2.5 text-xs text-zinc-300">
                      <span className="font-semibold text-white">
                        {clampDownloadPct(item.downloadProgress)}%
                      </span>
                      <span className="text-zinc-600">·</span>
                      <span>{(item.downloadSpeedMBs || 0).toFixed(1)} MB/s</span>
                      <span className="text-zinc-600">·</span>
                      <span>ETA ~{item.downloadEtaMin || 1}m</span>
                      <span className="text-zinc-600">·</span>
                      <span>{item.downloadSeeds || 45} seeds</span>
                    </div>
                  </div>

                  <div className="mt-1 truncate font-mono text-[11px] text-zinc-400">
                    {item.downloadRelease || 'Selecting highest-scored release...'}
                  </div>

                  <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="bg-accent h-full rounded-full transition-all duration-500"
                      style={{ width: `${item.downloadProgress || 0}%` }}
                    />
                  </div>

                  {isAdmin && (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => onSwapTorrent(item)}
                        className="bg-accent text-accent-fg inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Auto-Swap Faster Torrent
                      </button>
                      <button
                        onClick={() => onOpenReleases(item)}
                        className="glass-pill inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-zinc-200"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                        Pick Release
                      </button>
                      <button
                        onClick={() => onCancelDownload(item)}
                        className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg border border-red-400/25 bg-red-500/10 px-3 text-xs font-medium text-red-200 hover:bg-red-500/25"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Cancel &amp; Wipe
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="glass-panel rounded-2xl px-6 py-10 text-center">
            <p className="text-sm font-medium text-zinc-300">No active downloads</p>
            <p className="mt-1 text-xs text-zinc-500">
              Grab any title from your libraries or Discover to monitor live progress here.
            </p>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          <h2 className="font-display text-sm font-bold uppercase tracking-wider text-zinc-300">
            Recently Imported
          </h2>
        </div>

        <div className="glass-panel divide-y divide-white/[0.06] rounded-2xl">
          {ready.slice(0, 3).map((item) => (
            <div key={item.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <button
                onClick={() => onOpenItem(item)}
                className="flex min-w-0 items-center gap-3 text-left"
              >
                <img
                  src={item.poster}
                  alt={item.title}
                  className="h-11 w-8 shrink-0 rounded object-cover"
                />
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-white hover:underline">
                    {item.title}
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    {item.sizeGB?.toFixed(1)} GB · Installed in Jellyfin
                  </div>
                </div>
              </button>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  onClick={() => onWatchItem(item, item.resumeEpisode, item.resumeSeason)}
                  className="bg-accent text-accent-fg inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold"
                >
                  <Play className="h-3 w-3 fill-current" />
                  Watch
                </button>
                {isAdmin && (
                  <button
                    onClick={() => onFreeSpace(item)}
                    title="Delete files from disk"
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-zinc-400 hover:border-red-400/35 hover:bg-red-500/15 hover:text-red-200"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
