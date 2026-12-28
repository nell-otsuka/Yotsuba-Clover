import { formatGB } from '../../utils/downloads';
import type { computeCategoryStorageBreakdown } from '../../utils/storage';

interface StorageGroupMeta {
  id: string;
  name: string;
  color: string;
}

type StorageBreakdown = ReturnType<typeof computeCategoryStorageBreakdown>;

function formatPct(value: number, hasBytes: boolean): string {
  if (!hasBytes) return '0%';
  return value < 1 ? '<1%' : `${value}%`;
}

interface StorageBreakdownBarProps {
  groups: StorageGroupMeta[];
  breakdown: StorageBreakdown;
  barClass: string;
  isSpaceLoading: boolean;
}

export function StorageBreakdownBar({
  groups,
  breakdown,
  barClass,
  isSpaceLoading,
}: StorageBreakdownBarProps) {
  return (
    <div>
      <div className="flex h-3 w-full gap-px overflow-hidden rounded-full bg-white/[0.06]">
        {groups.map((meta, index) => {
          const slice = breakdown.slices[index];
          if (slice.widthPct <= 0) return null;
          const tooltip = `${meta.name}: ${formatGB(slice.gb)} (${formatPct(slice.mediaPct, slice.bytes > 0)} of media, ${formatPct(slice.pct, slice.bytes > 0)} of disk)`;
          return (
            <div
              key={meta.id}
              title={tooltip}
              className={`h-full ${meta.color} transition-colors`}
              style={{ width: `${slice.widthPct}%` }}
            />
          );
        })}
        {breakdown.otherWidthPct > 0 && (
          <div
            title={`Other Files: ${formatGB(breakdown.otherGB)} (${formatPct(breakdown.otherPct, breakdown.otherGB > 0)} of disk)`}
            className={`h-full ${barClass} transition-colors`}
            style={{ width: `${breakdown.otherWidthPct}%` }}
          />
        )}
        {breakdown.freeGB > 0 && (
          <div
            title={`Free space: ${formatGB(breakdown.freeGB)} (${formatPct(breakdown.freePct, breakdown.freeGB > 0)} of disk)`}
            className="h-full flex-1 bg-transparent"
          />
        )}
      </div>

      <div className="mt-2.5 grid grid-cols-2 justify-between gap-x-3 gap-y-1.5 whitespace-nowrap text-[11px] sm:justify-start sm:gap-x-4 sm:flex sm:flex-wrap sm:items-center text-zinc-400">
        {groups.map((meta, index) => {
          const slice = breakdown.slices[index];
          if (slice.bytes <= 0) return null;
          return (
            <span key={meta.id} className="inline-flex min-w-0 items-center gap-1.5 tabular-nums">
              <span className={`h-2 w-2 shrink-0 rounded-full ${meta.color}`} />
              <span className="truncate">{meta.name}</span>
              <span className="shrink-0">{formatGB(slice.gb)}</span>
            </span>
          );
        })}
        <span className="inline-flex items-center gap-1.5 tabular-nums">
          <span className={`h-2 w-2 rounded-full ${barClass}`} />
          <span>Other Files</span>
          {!isSpaceLoading && <span>{formatGB(breakdown.otherGB)}</span>}
        </span>
      </div>
    </div>
  );
}
