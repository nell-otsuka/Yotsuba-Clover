/** Anime has many tags. They come sorted, so the first ones say the most. */
const MAX_SHOWN = 6;

export function GenreTags({ genres, className = '' }: { genres: string[]; className?: string }) {
  if (genres.length === 0) return null;
  return (
    <span className={`flex flex-wrap gap-1.5 ${className}`}>
      {genres.slice(0, MAX_SHOWN).map((genre) => (
        <span
          key={genre}
          className="rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1 text-[11px] font-medium text-zinc-300 sm:px-2.5"
        >
          {genre}
        </span>
      ))}
    </span>
  );
}
