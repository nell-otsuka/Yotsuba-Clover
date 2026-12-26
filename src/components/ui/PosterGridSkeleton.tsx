/** The shape of one poster card while it loads. */
export function PosterSkeleton() {
  return (
    <div className="animate-pulse">
      <div className="aspect-[2/3] rounded-xl bg-white/[0.05]" />
      <div className="mt-3 h-3 w-3/4 rounded bg-white/[0.05]" />
      <div className="mt-2 h-2.5 w-1/2 rounded bg-white/[0.035]" />
    </div>
  );
}

/** Poster shapes shown while titles load. `className` sets the grid columns. */
export function PosterGridSkeleton({ className }: { className: string }) {
  return (
    <div role="status" aria-label="Loading" className={`grid ${className}`}>
      {Array.from({ length: 12 }, (_, index) => (
        <PosterSkeleton key={index} />
      ))}
    </div>
  );
}
