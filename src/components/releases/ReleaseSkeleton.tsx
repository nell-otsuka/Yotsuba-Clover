interface ReleaseSkeletonProps {
  isBest?: boolean;
  /** When episodes can be picked, which adds a line on larger screens. */
  hasEpisodes: boolean;
}

/** Built like a ReleaseRow, so that nothing moves when the real one takes its place. */
export function ReleaseSkeleton({ isBest = false, hasEpisodes }: ReleaseSkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className="animate-pulse rounded-xl border border-white/[0.08] bg-white/[0.025] p-3"
    >
      {isBest && <Line className="mb-1.5 h-[16.5px] w-24" />}
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <Line className="h-5 w-2/3 sm:w-1/2" />
          <Line className="mt-1.5 h-4 w-1/2 sm:w-1/3" />
          <Line className={`mt-1 h-[16.5px] w-2/5 ${hasEpisodes ? '' : 'sm:hidden'}`} />
        </div>
        <div className="h-9 w-9 shrink-0 rounded-xl bg-white/[0.06] max-sm:h-11 max-sm:w-11 sm:w-32" />
      </div>
      <div className="mt-2">
        <Line className="h-4 w-full sm:w-3/5" />
        <Line className="h-4 w-1/2 sm:hidden" />
      </div>
    </div>
  );
}

function Line({ className }: { className: string }) {
  return (
    <div className={`flex items-center ${className}`}>
      <div className="h-2.5 w-full rounded bg-white/10" />
    </div>
  );
}
