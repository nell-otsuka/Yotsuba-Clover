import { ReactNode } from 'react';
import { Activity, AlertTriangle, Compass, Loader2 } from 'lucide-react';
import { DownloadActions } from '../../components/downloads/downloadActions';
import { DownloadCard } from '../../components/downloads/DownloadCard';
import { useFeatures } from '../../hooks/useFeatures';
import { Download, MediaItem, RecentImport } from '../../types';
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
import { StorageSection } from './StorageSection';

interface DownloadsViewProps {
  items: MediaItem[];
  downloads: Download[];
  recent: RecentImport[];
  speedMBs: number | null;
  unreachable: string[];
  isLoaded: boolean;
  isServerAnswering: boolean;
  hasVpnProblem: boolean;
  /** Missing for people who can only look. */
  actions?: DownloadActions;
  onOpenDownload: (download: Download) => void;
  onOpenItem: (item: MediaItem) => void;
  onWatchItem: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onSwitchVpn?: () => void;
  onGoToDiscover: () => void;
  isAdmin: boolean;
  freeSpaceGB: number;
  totalSpaceGB: number;
  onDeleteTitle: (item: MediaItem) => void;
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
  hasVpnProblem,
  actions,
  onOpenDownload,
  onOpenItem,
  onWatchItem,
  onSwitchVpn,
  onGoToDiscover,
  isAdmin,
  freeSpaceGB,
  totalSpaceGB,
  onDeleteTitle,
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

  return (
    <div className="flex flex-col gap-6 pb-14">
      {!isServerAnswering && (
        <Notice>The server does not answer. This list can be out of date.</Notice>
      )}
      {unreachable.length > 0 && (
        <Notice>
          {unreachable.join(' and ')} {unreachable.length === 1 ? 'does' : 'do'} not answer. Some
          downloads can be missing or out of date.
        </Notice>
      )}
      {hasVpnProblem && (
        <Notice>
          The VPN has a problem, so downloads are paused.
          {onSwitchVpn && (
            <button
              onClick={onSwitchVpn}
              className="ml-2 font-semibold text-white underline underline-offset-2"
            >
              Switch VPN Node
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
            {isLoaded || !isServerAnswering ? (
              <>
                <p className="text-sm font-medium text-zinc-300">Nothing is downloading</p>
                {discover && (
                  <button
                    onClick={onGoToDiscover}
                    className="glass-pill inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-medium text-zinc-200 transition-colors max-sm:h-11"
                  >
                    <Compass className="h-3.5 w-3.5 text-zinc-400" />
                    Discover
                  </button>
                )}
              </>
            ) : (
              <Loader2 aria-label="Loading" className="mx-auto h-5 w-5 animate-spin" />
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

      <StorageSection
        isAdmin={isAdmin}
        freeSpaceGB={freeSpaceGB}
        totalSpaceGB={totalSpaceGB}
        items={items}
        onOpenReleases={onOpenReleases}
        onDeleteTitle={onDeleteTitle}
        onOpenItem={onOpenItem}
      />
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
