import { AlertTriangle } from 'lucide-react';
import type { DownloadSummary } from '../../utils/downloads';

/** What is downloading, in the corner of a card. */
export function DownloadBadge({ download }: { download: DownloadSummary | null }) {
  if (!download) return null;
  return (
    <div className="absolute left-2 top-2">
      <span className="flex items-center gap-1 rounded-md border border-white/20 bg-black/80 px-1.5 py-0.5 text-[10px] font-semibold text-white backdrop-blur-md">
        {download.needsAttention ? (
          <AlertTriangle className="h-2.5 w-2.5 text-amber-400" />
        ) : (
          <span className="bg-accent h-1.5 w-1.5 animate-pulse rounded-full" />
        )}
        {download.label}
      </span>
    </div>
  );
}
