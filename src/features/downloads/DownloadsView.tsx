import { ReactNode } from 'react';
import { Activity, AlertTriangle, HardDrive, Loader2 } from 'lucide-react';
import { DownloadActions } from '../../components/downloads/downloadActions';
import { DownloadCard } from '../../components/downloads/DownloadCard';
import { Download, MediaItem, RecentImport } from '../../types';
import {
  formatGB,
  formatSpeed,
  isOpen,
  listNewSeasons,
  listRecentAdditions,
  needsAttention,
} from '../../utils/downloads';
import { NewSeasons } from './NewSeasons';
import { RecentAdditions } from './RecentAdditions';

interface DownloadsViewProps {
  items: MediaItem[];
  downloads: Download[];
  recent: RecentImport[];
  speedMBs: number | null;
  freeGB: number | null;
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
  /** Missing for people who can only look. */
  onOpenReleases?: (item: MediaItem, season: number) => void;
}

export function DownloadsView({
  items,
  downloads,
  recent,
  speedMBs,
  freeGB,
  unreachable,
  isLoaded,
  isServerAnswering,
  hasVpnProblem,
  actions,
  onOpenDownload,
  onOpenItem,
  onWatchItem,
  onSwitchVpn,
  onOpenReleases,
}: DownloadsViewProps) {
  const open = downloads.filter(isOpen);
  const problems = open.filter(needsAttention);
  const running = open.filter((d) => !needsAttention(d));
  const newSeasons = onOpenReleases ? listNewSeasons(items) : [];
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
          <div className="flex items-center gap-4 text-xs tabular-nums text-zinc-400">
            {speedMBs !== null && (
              <span className="inline-flex items-center gap-1.5">
                <Activity className="h-3.5 w-3.5" />
                {formatSpeed(speedMBs)}
              </span>
            )}
            {freeGB !== null && (
              <span className="inline-flex items-center gap-1.5">
                <HardDrive className="h-3.5 w-3.5" />
                {formatGB(freeGB)} free
              </span>
            )}
          </div>
        }
      >
        {running.length > 0 ? (
          list(running)
        ) : (
          <div className="glass-panel flex items-center justify-center rounded-2xl px-6 py-16 text-sm font-medium text-zinc-200">
            {isLoaded || !isServerAnswering ? (
              'Nothing is downloading'
            ) : (
              <Loader2 aria-label="Loading" className="h-5 w-5 animate-spin" />
            )}
          </div>
        )}
      </Section>

      {onOpenReleases && newSeasons.length > 0 && (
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

function Section({
  title,
  side,
  children,
}: {
  title: string;
  side?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-base font-bold tracking-tight text-white sm:text-lg">
          {title}
        </h2>
        {side}
      </div>
      {children}
    </section>
  );
}
