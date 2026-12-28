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

export interface DownloadsFeedProps {
  downloads: Download[];
  recent: RecentImport[];
  speedMBs: number | null;
  unreachable: string[];
  isLoaded: boolean;
  isServerAnswering: boolean;
}

export interface DownloadsVpnProps {
  isDown: boolean;
  isReconnecting?: boolean;
  onReconnect?: () => void;
}

export interface DownloadsNavigationProps {
  onOpenDownload: (download: Download) => void;
  onOpenItem: (item: MediaItem) => void;
  onWatchItem: (item: MediaItem) => void;
  onGoToDiscover: () => void;
  onOpenReleases: (item: MediaItem, season?: number) => void;
}

export interface DownloadsViewProps {
  items: MediaItem[];
  isAdmin: boolean;
  /** Missing for people who can only look. */
  actions?: DownloadActions;
  feed: DownloadsFeedProps;
  vpn: DownloadsVpnProps;
  navigation: DownloadsNavigationProps;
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

function DownloadsNotices({
  isServerAnswering,
  unreachable,
  vpn,
}: {
  isServerAnswering: boolean;
  unreachable: string[];
  vpn: DownloadsVpnProps;
}) {
  const isReconnecting = vpn.isReconnecting ?? false;
  return (
    <>
      {!isServerAnswering && (
        <Notice>Yotsuba does not answer. This list can be out of date.</Notice>
      )}
      {unreachable.length > 0 && (
        <Notice>
          {LIST.format(unreachable)} {unreachable.length === 1 ? 'does' : 'do'} not answer. Some
          downloads can be missing or out of date.
        </Notice>
      )}
      {vpn.isDown && (
        <Notice>
          The VPN is not connected. Downloads wait until it is back.
          {vpn.onReconnect && (
            <button
              type="button"
              onClick={vpn.onReconnect}
              disabled={isReconnecting}
              className={`${SMALL_BUTTON_CLASS} mt-2 flex`}
            >
              {isReconnecting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Reconnect VPN
            </button>
          )}
        </Notice>
      )}
    </>
  );
}

export function DownloadsView({
  items,
  isAdmin,
  actions,
  feed,
  vpn,
  navigation,
}: DownloadsViewProps) {
  const open = feed.downloads.filter(isOpen);
  const problems = open.filter(needsAttention);
  const running = open.filter((d) => !needsAttention(d));
  const { discover, canDownload } = useFeatures();
  const newSeasons = isAdmin && canDownload('tv') ? listNewSeasons(items) : [];
  const additions = listRecentAdditions(feed.recent, items);
  const renderList = (shown: Download[]) =>
    shown.map((download) => (
      <DownloadCard
        key={download.id}
        download={download}
        actions={actions}
        onOpen={navigation.onOpenDownload}
      />
    ));

  // Everything at once, or what comes first pushes the rest down
  if (!feed.isLoaded && feed.isServerAnswering) {
    return (
      <Loader2 aria-label="Loading" className="mx-auto my-16 h-6 w-6 animate-spin text-zinc-500" />
    );
  }

  return (
    <div className="flex flex-col gap-6 pb-14">
      <h1 className="sr-only">Downloads</h1>
      <DownloadsNotices
        isServerAnswering={feed.isServerAnswering}
        unreachable={feed.unreachable}
        vpn={vpn}
      />

      {problems.length > 0 && <Section title="Needs Attention">{renderList(problems)}</Section>}

      <Section
        title="In Progress"
        side={
          running.length > 0 && feed.speedMBs !== null ? (
            <span className="inline-flex items-center gap-1.5 text-xs tabular-nums text-zinc-400">
              <Activity className="h-3.5 w-3.5" />
              {formatSpeed(feed.speedMBs)}
            </span>
          ) : null
        }
      >
        {running.length > 0 ? (
          renderList(running)
        ) : (
          <div className="glass-panel flex min-h-[68px] items-center justify-between gap-3 rounded-2xl px-4 py-3">
            <p className="text-sm font-medium text-zinc-300">Nothing is downloading</p>
            {discover && (
              <button type="button" onClick={navigation.onGoToDiscover} className={SMALL_BUTTON_CLASS}>
                <Compass className="h-3.5 w-3.5 text-zinc-400" />
                Open Discover
              </button>
            )}
          </div>
        )}
      </Section>

      {newSeasons.length > 0 && (
        <Section title="New Seasons">
          <NewSeasons
            items={newSeasons}
            onOpenItem={navigation.onOpenItem}
            onOpenReleases={navigation.onOpenReleases}
          />
        </Section>
      )}

      {additions.length > 0 && (
        <Section title="Recently Added">
          <RecentAdditions
            additions={additions}
            onOpenItem={navigation.onOpenItem}
            onWatchItem={navigation.onWatchItem}
          />
        </Section>
      )}
    </div>
  );
}
