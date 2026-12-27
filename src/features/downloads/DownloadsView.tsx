import type { ReactNode } from 'react';
import { Activity, AlertTriangle, Compass, Loader2 } from 'lucide-react';
import { SMALL_BUTTON_CLASS } from '../../components/ui/buttonClasses';
import type { DownloadActions } from '../../components/downloads/downloadActions';
import { DownloadCard } from '../../components/downloads/DownloadCard';
import { useFeatures } from '../../hooks/useFeatures';
import type { Download, MediaItem, RecentImport } from '../../types';
import {
  formatSpeed,
  isOpen,
  listNewSeasons,
  listRecentAdditions,
  needsAttention,
} from '../../utils/downloads';
import { NewSeasons } from './NewSeasons';
import { RecentAdditions } from './RecentAdditions';
import { Section } from './Section';

/** "Sonarr, Radarr and qBittorrent" */
const LIST = new Intl.ListFormat('en-GB');

interface DownloadsViewProps {
  items: MediaItem[];
  downloads: Download[];
  recent: RecentImport[];
  speedMBs: number | null;
  unreachable: string[];
  isLoaded: boolean;
  isServerAnswering: boolean;
  isVpnDown: boolean;
  /** Missing for people who can only look. */
  actions?: DownloadActions;
  onOpenDownload: (download: Download) => void;
  onOpenItem: (item: MediaItem) => void;
  onWatchItem: (item: MediaItem) => void;
  onReconnectVpn?: () => void;
  isReconnectingVpn?: boolean;
  onGoToDiscover: () => void;
  isAdmin: boolean;
  onOpenReleases: (item: MediaItem, season?: number) => void;
}

export function DownloadsView({
  items,
  downloads,
  recent,
  speedMBs,
  unreachable,
  isLoaded,
  isServerAnswering,
  isVpnDown,
  actions,
  onOpenDownload,
  onOpenItem,
  onWatchItem,
  onReconnectVpn,
  isReconnectingVpn = false,
  onGoToDiscover,
  isAdmin,
  onOpenReleases,
}: DownloadsViewProps) {
  const open = downloads.filter(isOpen);
  const problems = open.filter(needsAttention);
  const running = open.filter((d) => !needsAttention(d));
  const { discover, canDownload } = useFeatures();
  const newSeasons = isAdmin && canDownload('tv') ? listNewSeasons(items) : [];
  const additions = listRecentAdditions(recent, items);
  const list = (shown: Download[]) =>
    shown.map((download) => (
      <DownloadCard
        key={download.id}
        download={download}
        actions={actions}
        onOpen={onOpenDownload}
      />
    ));

  // Everything at once, or what comes first pushes the rest down
  if (!isLoaded && isServerAnswering) {
    return (
      <Loader2 aria-label="Loading" className="mx-auto my-16 h-6 w-6 animate-spin text-zinc-500" />
    );
  }

  return (
    <div className="flex flex-col gap-6 pb-14">
      {!isServerAnswering && (
        <Notice>Yotsuba does not answer. This list can be out of date.</Notice>
      )}
      {unreachable.length > 0 && (
        <Notice>
          {LIST.format(unreachable)} {unreachable.length === 1 ? 'does' : 'do'} not answer. Some
          downloads can be missing or out of date.
        </Notice>
      )}
      {isVpnDown && (
        <Notice>
          The VPN is not connected. Downloads wait until it is back.
          {onReconnectVpn && (
            <button
              onClick={onReconnectVpn}
              disabled={isReconnectingVpn}
              className={`${SMALL_BUTTON_CLASS} mt-2 flex`}
            >
              {isReconnectingVpn && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Reconnect VPN
            </button>
          )}
        </Notice>
      )}

      {problems.length > 0 && <Section title="Needs Attention">{list(problems)}</Section>}

      <Section
        title="In Progress"
        side={
          running.length > 0 && speedMBs !== null ? (
            <span className="inline-flex items-center gap-1.5 text-xs tabular-nums text-zinc-400">
              <Activity className="h-3.5 w-3.5" />
              {formatSpeed(speedMBs)}
            </span>
          ) : null
        }
      >
        {running.length > 0 ? (
          list(running)
        ) : (
          <div className="glass-panel flex min-h-[68px] items-center justify-between gap-3 rounded-2xl px-4 py-3">
            <p className="text-sm font-medium text-zinc-300">Nothing is downloading</p>
            {discover && (
              <button onClick={onGoToDiscover} className={SMALL_BUTTON_CLASS}>
                <Compass className="h-3.5 w-3.5 text-zinc-400" />
                Open Discover
              </button>
            )}
          </div>
        )}
      </Section>

      {newSeasons.length > 0 && (
        <Section title="New Seasons">
          <NewSeasons items={newSeasons} onOpenItem={onOpenItem} onOpenReleases={onOpenReleases} />
        </Section>
      )}

      {additions.length > 0 && (
        <Section title="Recently Added">
          <RecentAdditions
            additions={additions}
            onOpenItem={onOpenItem}
            onWatchItem={onWatchItem}
          />
        </Section>
      )}
    </div>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <div
      role="status"
      className="flex items-start gap-2.5 rounded-xl border border-amber-400/25 bg-amber-500/10 px-4 py-3 text-xs leading-relaxed text-amber-200"
    >
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
      <span>{children}</span>
    </div>
  );
}
